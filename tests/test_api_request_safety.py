import pytest
from httpx import ASGITransport, AsyncClient

from api.main import create_app


pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def client():
    async with AsyncClient(transport=ASGITransport(app=create_app()), base_url="http://test") as client:
        yield client


async def test_desktop_checks_origin_before_calculating():
    base_url = "http://127.0.0.1:8766"
    transport = ASGITransport(app=create_app(desktop=True))
    async with AsyncClient(transport=transport, base_url=base_url) as desktop:
        inputs = {"frequency": 2.4e9}
        for origin in ("https://example.com", "http://127.0.0.1:5173", "null"):
            denied = await desktop.post("/calculate/wavelength", json=inputs, headers={"Origin": origin})
            assert denied.status_code == 403
            assert "access-control-allow-origin" not in denied.headers

        denied = await desktop.post("/calculate/wavelength", json=inputs, headers={"Sec-Fetch-Site": "cross-site"})
        assert denied.status_code == 403

        result = await desktop.post("/calculate/wavelength", json=inputs, headers={"Origin": base_url})
        assert result.status_code == 200
        assert result.headers["cross-origin-resource-policy"] == "same-origin"
        assert result.headers["x-content-type-options"] == "nosniff"
        assert result.headers["referrer-policy"] == "no-referrer"


async def test_web_cors_allows_dev_and_configured_origin_only(monkeypatch):
    monkeypatch.setenv("ANTENNALAB_CORS_ORIGINS", "https://measurements.example, *")
    transport = ASGITransport(app=create_app())
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        for origin in ("http://localhost:5173", "https://measurements.example"):
            allowed = await client.options("/calculate/wavelength", headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type, accept-language",
            })
            assert allowed.status_code == 200
            assert allowed.headers["access-control-allow-origin"] == origin
            assert "access-control-allow-credentials" not in allowed.headers

        result = await client.get("/antennas", headers={"Origin": "https://outside.example"})
        assert result.status_code == 200
        assert "access-control-allow-origin" not in result.headers


async def test_request_body_limit_applies_to_complete_and_chunked_json(client):
    within_limit = {"frequency": 2.4e9, "metadata": "a" * 2048}
    assert (await client.post("/calculate/wavelength", json=within_limit)).status_code == 200

    over_limit = {"frequency": 2.4e9, "metadata": "a" * (32 * 1024)}
    complete = await client.post("/calculate/wavelength", json=over_limit)
    assert complete.status_code == 413

    async def stream_json():
        yield b'{"frequency": 2400000000, "metadata": "'
        yield b"a" * (16 * 1024)
        yield b"a" * (16 * 1024)
        yield b'"}'

    chunked = await client.post(
        "/calculate/wavelength", content=stream_json(), headers={"Content-Type": "application/json"},
    )
    assert chunked.status_code == 413


async def test_json_body_shape_and_media_type(client):
    wrong_type = await client.post(
        "/calculate/wavelength", content='{"frequency": 2400000000}', headers={"Content-Type": "text/plain"},
    )
    assert wrong_type.status_code == 415

    wrong_shape = await client.post("/calculate/wavelength", json=[1])
    assert wrong_shape.status_code == 422
    detail, = wrong_shape.json()["detail"]
    assert detail["loc"] == ["body"]
    assert set(detail) == {"loc", "type", "msg"}

    nonfinite = await client.post(
        "/calculate/wavelength", content="1e309", headers={"Content-Type": "application/json"},
    )
    assert nonfinite.status_code == 422
    assert nonfinite.json()["detail"][0]["loc"] == ["body"]


@pytest.mark.parametrize("route, inputs", [
    ("/calculate/wavelength", {"frequency": 1e-310}),
    ("/report/wavelength", {"frequency": 1e-310}),
    ("/calculate/microstrip_patch", {"frequency": 2.4e9, "er": 4.4, "h": 1.6, "target_impedance": 300}),
])
async def test_model_domain_errors_are_localized(client, route, inputs):
    response = await client.post(route, json=inputs, headers={"Accept-Language": "tr"})
    assert response.status_code == 422
    assert response.json()["detail"] == [{
        "type": "model_range", "loc": ["body"],
        "msg": "Girilen değerler bu modelin sayısal aralığı dışında.",
    }]
