import pytest
from httpx import ASGITransport, AsyncClient

from api import main


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.mark.anyio
async def test_legacy_antenna_routes():
    transport = ASGITransport(app=main.app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        catalogue = await client.get("/antennas")
        assert catalogue.status_code == 200
        assert any(antenna["name"] == "microstrip_patch" for antenna in catalogue.json())

        inputs = {"frequency": 2.4e9, "er": 4.4, "h": 1.6}
        response = await client.post("/calculate/microstrip_patch", json=inputs)
        assert response.status_code == 200
        payload = response.json()
        assert payload.keys() == {"results", "warnings", "geometry", "disclaimer"}
        outputs = {item["key"]: item["value"] for item in payload["results"]}
        assert outputs["width"] == pytest.approx(38.04, rel=0.01)

        export = await client.post("/export/microstrip_patch/openems", json=inputs)
        assert export.status_code == 200
        assert export.headers["content-disposition"] == (
            'attachment; filename="microstrip_patch_openems.py"'
        )
        assert "AddLumpedPort" in export.text

        missing = await client.post("/calculate/unknown", json=inputs)
        assert missing.status_code == 404
        assert missing.json() == {"detail": "Unknown antenna type: unknown"}


@pytest.mark.anyio
async def test_example_and_unknown_route_with_frontend_mounted(monkeypatch, tmp_path):
    (tmp_path / "index.html").write_text("<h1>AntennaLab</h1>", encoding="utf-8")
    monkeypatch.setattr(main, "_DIST", tmp_path)

    transport = ASGITransport(app=main.create_app())
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        assert (await client.get("/")).text == "<h1>AntennaLab</h1>"
        response = await client.get("/api/measurements/example")
        assert response.status_code == 200
        assert (await client.get("/api/measurements/unknown")).status_code == 404
        assert (await client.post("/api/measurements/example")).status_code == 405

    trace = response.json()
    assert trace["id"] == "bfcn-2450"
    assert trace["source"]["url"].startswith("https://www.minicircuits.com/")
    assert trace["band_mhz"] == {"start": 2400.0, "end": 2550.0}
    frequencies = trace["frequency_mhz"]
    assert frequencies == sorted(set(frequencies))
    assert len(frequencies) == len(trace["s11_db"]) == len(trace["s21_db"]) == 11
    sample = frequencies.index(2450.0)
    assert trace["s11_db"][sample] == -19.14
    assert trace["s21_db"][sample] == -2.03


@pytest.mark.anyio
async def test_desktop_serves_local_ui_and_api(monkeypatch, tmp_path):
    (tmp_path / "index.html").write_text("<h1>AntennaLab</h1>", encoding="utf-8")
    monkeypatch.setattr(main, "_DIST", tmp_path)
    transport = ASGITransport(app=main.create_app(desktop=True))

    async with AsyncClient(transport=transport, base_url="http://127.0.0.1") as client:
        home = await client.get("/")
        assert home.text == "<h1>AntennaLab</h1>"
        assert "connect-src 'self'" in home.headers["content-security-policy"]
        assert "font-src 'self'" in home.headers["content-security-policy"]
        response = await client.get("/api/measurements/example", headers={"Origin": "https://example.com"})
        assert response.status_code == 200
        assert "access-control-allow-origin" not in response.headers
        assert (await client.get("/antennas", headers={"Host": "example.com"})).status_code == 400
        assert (await client.get("/docs")).status_code == 404
