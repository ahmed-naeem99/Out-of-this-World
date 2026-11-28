import pytest
import requests
import responses

from firewatch.firms import (
    FirmsClient,
    FirmsConfigError,
    FirmsRequestError,
    fetch_all,
)

BBOX = (-141, 41, -52, 84)
BASE = "https://firms.modaps.eosdis.nasa.gov/api/area/csv"


def url(sensor, days):
    return f"{BASE}/KEY123/{sensor}/-141,41,-52,84/{days}"


def client():
    return FirmsClient("KEY123", retries=3, backoff=0, sleep=lambda s: None)


@responses.activate
def test_fetch_ok_parses_rows(fixtures_dir):
    body = (fixtures_dir / "VIIRS_NOAA20_NRT.csv").read_text()
    responses.get(url("VIIRS_NOAA20_NRT", 2), body=body)
    df = client().fetch("VIIRS_NOAA20_NRT", BBOX, 2)
    assert len(df) == 8 and df.family.eq("viirs").all()


@responses.activate
def test_header_only_response_is_empty_not_error(fixtures_dir):
    responses.get(url("VIIRS_SNPP_NRT", 2), body=(fixtures_dir / "VIIRS_SNPP_NRT.csv").read_text())
    assert client().fetch("VIIRS_SNPP_NRT", BBOX, 2).empty


def test_day_range_is_clamped_to_the_sensor_maximum():
    c = client()
    assert c.url("GOES_NRT", BBOX, 7).endswith("/2")
    assert c.url("VIIRS_NOAA20_NRT", BBOX, 7).endswith("/5")
    assert c.url("VIIRS_NOAA20_NRT", BBOX, 0).endswith("/1")


@pytest.mark.parametrize("fixture", ["invalid_key.txt", "invalid_day_range.txt"])
@responses.activate
def test_config_errors_raise_immediately_without_retry(fixtures_dir, fixture):
    responses.get(url("MODIS_NRT", 2), body=(fixtures_dir / fixture).read_text(), status=400)
    with pytest.raises(FirmsConfigError):
        client().fetch("MODIS_NRT", BBOX, 2)
    assert len(responses.calls) == 1


@responses.activate
def test_invalid_key_with_http_200_is_still_a_config_error(fixtures_dir):
    responses.get(url("MODIS_NRT", 2), body=(fixtures_dir / "invalid_key.txt").read_text())
    with pytest.raises(FirmsConfigError):
        client().fetch("MODIS_NRT", BBOX, 2)


@responses.activate
def test_server_error_is_retried_then_succeeds(fixtures_dir):
    body = (fixtures_dir / "MODIS_NRT.csv").read_text()
    responses.get(url("MODIS_NRT", 2), status=503)
    responses.get(url("MODIS_NRT", 2), body=body)
    assert len(client().fetch("MODIS_NRT", BBOX, 2)) == 8
    assert len(responses.calls) == 2


@responses.activate
def test_persistent_server_error_raises_request_error_after_retries():
    responses.get(url("MODIS_NRT", 2), status=500)
    with pytest.raises(FirmsRequestError):
        client().fetch("MODIS_NRT", BBOX, 2)
    assert len(responses.calls) == 3


@responses.activate
def test_timeout_is_retried():
    responses.get(url("MODIS_NRT", 2), body=requests.exceptions.ConnectTimeout())
    with pytest.raises(FirmsRequestError):
        client().fetch("MODIS_NRT", BBOX, 2)
    assert len(responses.calls) == 3


@responses.activate
def test_key_never_appears_in_error_messages():
    responses.get(url("MODIS_NRT", 2), status=500)
    with pytest.raises(FirmsRequestError) as e:
        client().fetch("MODIS_NRT", BBOX, 2)
    assert "KEY123" not in str(e.value)


@responses.activate
def test_fetch_all_isolates_sensor_failures(fixtures_dir):
    responses.get(
        url("VIIRS_NOAA20_NRT", 2), body=(fixtures_dir / "VIIRS_NOAA20_NRT.csv").read_text()
    )
    responses.get(url("MODIS_NRT", 2), status=500)
    responses.get(url("VIIRS_SNPP_NRT", 2), body=(fixtures_dir / "VIIRS_SNPP_NRT.csv").read_text())
    results = fetch_all(client(), BBOX, ["VIIRS_NOAA20_NRT", "MODIS_NRT", "VIIRS_SNPP_NRT"], days=2)
    by = {r.sensor: r for r in results}
    assert by["VIIRS_NOAA20_NRT"].status == "ok" and by["VIIRS_NOAA20_NRT"].rows == 8
    assert by["MODIS_NRT"].status == "down" and by["MODIS_NRT"].error
    assert by["VIIRS_SNPP_NRT"].status == "empty"


@responses.activate
def test_fetch_all_lets_config_errors_fail_the_run(fixtures_dir):
    responses.get(
        url("VIIRS_NOAA20_NRT", 2), body=(fixtures_dir / "invalid_key.txt").read_text(), status=400
    )
    with pytest.raises(FirmsConfigError):
        fetch_all(client(), BBOX, ["VIIRS_NOAA20_NRT"], days=2)
