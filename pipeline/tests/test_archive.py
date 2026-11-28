from firewatch.archive import build_mask_from_archives, read_archive

HEADER = "latitude,longitude,bright_ti4,acq_date,acq_time,confidence,type\n"


def write(tmp_path, name, rows):
    p = tmp_path / name
    p.write_text(HEADER + "".join(f"{a},{b},300,{d},0100,n,0\n" for a, b, d in rows))
    return str(p)


def test_read_archive_crops_to_bbox(tmp_path):
    p = write(
        tmp_path,
        "a.csv",
        [(41.5, -87.4, "2020-01-01"), (35.0, -100.0, "2020-01-01"), (55, -115, "2020-02-01")],
    )
    df = read_archive(p, bbox=(-141, 41, -52, 84))
    assert len(df) == 2


def test_mask_combines_several_archives_and_ignores_type_flag(tmp_path):
    rows = [(41.63, -87.47, f"{y}-{m:02d}-10") for y in (2019, 2020, 2021) for m in (3, 9)]
    a = write(tmp_path, "us_2019.csv", [r for r in rows if r[2].startswith("2019")])
    b = write(tmp_path, "us_2020.csv", [r for r in rows if not r[2].startswith("2019")])
    mask = build_mask_from_archives(
        [a, b], min_years=3, min_months=4, dilate=0, bbox=(-141, 41, -52, 84)
    )
    assert mask.contains([41.63], [-87.47])[0]
    assert mask.meta["uses_firms_type_flag"] is False
