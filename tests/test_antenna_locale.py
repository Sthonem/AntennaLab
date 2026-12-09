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


async def test_catalogue_language_preserves_calculator_and_field_ids(client):
    english = (await client.get("/antennas")).json()
    response = await client.get("/antennas", headers={"Accept-Language": "tr-TR,en;q=0.8"})
    turkish = response.json()

    assert "Accept-Language" in (value.strip() for value in response.headers["Vary"].split(","))
    assert [entry["name"] for entry in turkish] == [entry["name"] for entry in english]
    for original, localized in zip(english, turkish):
        assert original["label"] != localized["label"]
        assert original["description"] != localized["description"]
        for original_field, localized_field in zip(original["schema"], localized["schema"], strict=True):
            assert original_field["label"] != localized_field["label"]
            assert {**localized_field, "label": original_field["label"], "help": original_field["help"]} == original_field
            if original_field["help"]:
                assert original_field["help"] != localized_field["help"]

    for accept_language in ("de-DE", "tr;q=0", "en;q=1,tr;q=0.5"):
        fallback = await client.get("/antennas", headers={"Accept-Language": accept_language})
        assert fallback.json() == english


async def test_calculation_language_preserves_dynamic_values_and_warning_levels(client):
    path = "/calculate/microstrip_patch"
    inputs = {"frequency": 2.4e9, "er": 4.4, "h": 1.6, "max_freq_ghz": 2, "target_impedance": 60}
    english = (await client.post(path, json=inputs)).json()
    turkish = (await client.post(path, json=inputs, headers={"Accept-Language": "tr"})).json()

    assert turkish["geometry"] == english["geometry"]
    assert turkish["disclaimer"] != english["disclaimer"]
    for original, localized in zip(english["results"], turkish["results"], strict=True):
        assert original["label"] != localized["label"]
        assert {**localized, "label": original["label"]} == original
    labels = {output["key"]: output["label"] for output in turkish["results"]}
    assert labels["feed_line_width"] == "60 Ω besleme hattı genişliği"
    note, = turkish["warnings"]
    assert note["severity"] == english["warnings"][0]["severity"] == "WARNING"
    assert "Frekans (2.40 GHz)" in note["message"]
    assert "2 GHz" in note["message"]


async def test_turkish_validation_and_pattern_label_keep_machine_values(client):
    headers = {"Accept-Language": "tr"}
    failed = await client.post("/calculate/wavelength", json={"frequency": 0}, headers=headers)
    assert failed.status_code == 422
    assert failed.json()["detail"] == [
        {"type": "greater_than", "loc": ["body", "frequency"], "msg": "0 Hz değerinden büyük bir sayı girin."},
    ]

    inputs = {"frequency": 2.4e9, "n_elements": 4, "sidelobe_db": 45}
    english = (await client.post("/pattern/linear_array", json=inputs)).json()
    turkish = (await client.post("/pattern/linear_array", json=inputs, headers=headers)).json()
    assert turkish == {**english, "plane_label": "Dizi faktörü (4 eleman, Chebyshev yan lob seviyesi 45 dB)"}

    unsupported = await client.post("/pattern/wavelength", json=inputs, headers=headers)
    assert unsupported.status_code == 404
    assert unsupported.json()["detail"] == "Bu anten için ışıma deseni yok."


async def test_openems_export_content_and_name_do_not_depend_on_language(client):
    path = "/export/microstrip_patch/openems"
    inputs = {"frequency": 2.4e9, "er": 4.4, "h": 1.6}
    english = await client.post(path, json=inputs)
    turkish = await client.post(path, json=inputs, headers={"Accept-Language": "tr"})
    assert english.status_code == turkish.status_code == 200
    assert english.content == turkish.content
    assert english.headers["Content-Disposition"] == turkish.headers["Content-Disposition"]
