from math import isfinite

import pytest
from httpx import ASGITransport, AsyncClient

from api.main import app


pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client


@pytest.mark.parametrize("route", [
    "/calculate/microstrip_patch",
    "/report/microstrip_patch",
    "/pattern/dipole",
    "/response/microstrip_patch",
    "/sensitivity/microstrip_patch",
    "/export/microstrip_patch/dxf",
    "/export/microstrip_patch/openems",
])
async def test_all_design_routes_report_missing_frequency(client, route):
    response = await client.post(route, json={"er": 4.4, "h": 1.6})
    assert response.status_code == 422
    assert response.json()["detail"] == [
        {"type": "missing", "loc": ["body", "frequency"], "msg": "Field required."}
    ]


@pytest.mark.parametrize("value,error_type", [
    ("0", "greater_than"),
    ("-5", "greater_than"),
    ("true", "float_type"),
    ("null", "float_type"),
    ('"2.4e9"', "float_type"),
    ('"2.4 GHz"', "float_type"),
    ("[]", "float_type"),
    ("{}", "float_type"),
    ("NaN", "finite_number"),
    ("Infinity", "finite_number"),
    ("-Infinity", "finite_number"),
    ("1e309", "finite_number"),
    ("1" + "0" * 310, "finite_number"),
])
async def test_invalid_frequency_is_a_serializable_field_error(client, value, error_type):
    response = await client.post(
        "/calculate/wavelength",
        content=f'{{"frequency": {value}}}',
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 422
    error, = response.json()["detail"]
    assert error["type"] == error_type
    assert error["loc"] == ["body", "frequency"]


@pytest.mark.parametrize("name,inputs,expected", [
    ("microstrip_patch", {}, {"er": "missing", "h": "missing"}),
    ("microstrip_patch", {"er": 0.9, "h": 0, "target_impedance": -50}, {
        "er": "greater_than_equal", "h": "greater_than_equal", "target_impedance": "greater_than_equal",
    }),
    ("microstrip_patch", {"er": 4.4, "h": 1.6, "tan_d": -0.02, "max_freq_ghz": "3"}, {
        "tan_d": "greater_than_equal", "max_freq_ghz": "float_type",
    }),
    ("wavelength", {"velocity_factor": 1.1}, {"velocity_factor": "less_than_equal"}),
    ("dipole", {"k": -1}, {"k": "greater_than_equal"}),
    ("yagi_uda", {"n_directors": 2.5}, {"n_directors": "int_from_float"}),
    ("linear_array", {"n_elements": 65, "scan_angle": -100}, {
        "n_elements": "less_than_equal", "scan_angle": "greater_than_equal",
    }),
])
async def test_calculator_schema_bounds_and_patch_extensions(client, name, inputs, expected):
    response = await client.post(f"/calculate/{name}", json={"frequency": 2.4e9, **inputs})
    assert response.status_code == 422
    errors = response.json()["detail"]
    assert all(item["loc"][0] == "body" for item in errors)
    assert {item["loc"][1]: item["type"] for item in errors} == expected


async def test_antenna_catalogue_and_band_presets_still_calculate(client):
    catalogue = (await client.get("/antennas")).json()
    bands = (await client.get("/bands")).json()
    assert len(catalogue) == 8
    assert bands
    for antenna in catalogue:
        # Use the defaults sent by the UI. Material choice is separate metadata.
        defaults = {field["key"]: field["default"] for field in antenna["schema"] if field["type"] == "number"}
        for band in bands:
            design = {**defaults, "frequency": band["frequency_hz"]}
            response = await client.post(f"/calculate/{antenna['name']}", json=design)
            assert response.status_code == 200, (antenna["name"], band["id"], response.text)
            results = response.json()["results"]
            assert results and all(isfinite(result["value"]) for result in results)


async def test_optional_defaults_and_supported_design_routes(client):
    patch = {
        "frequency": 2.4e9, "er": 4.4, "h": 1.6,
        "_material_name": "FR-4 (Standard)", "tan_d": 0, "max_freq_ghz": None,
    }
    pdf = await client.post("/report/microstrip_patch", json=patch)
    assert pdf.status_code == 200
    assert pdf.content.startswith(b"%PDF-")
    for route in (
        "/response/microstrip_patch", "/sensitivity/microstrip_patch",
        "/export/microstrip_patch/dxf", "/export/microstrip_patch/openems",
    ):
        assert (await client.post(route, json=patch)).status_code == 200

    minimal = {"frequency": 2.4e9}
    assert (await client.post("/pattern/dipole", json=minimal)).status_code == 200
    assert (await client.post("/pattern/wavelength", json=minimal)).status_code == 404

    for name, fields in (
        ("yagi_uda", {"n_directors": 0}),
        ("linear_array", {"scan_angle": -25}),
        ("linear_array", {"scan_angle": 0, "n_elements": 8.0}),
    ):
        assert (await client.post(f"/calculate/{name}", json={**minimal, **fields})).status_code == 200
