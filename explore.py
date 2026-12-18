import boon, sys, polars as pl
pl.Config.set_tbl_cols(40); pl.Config.set_tbl_width_chars(220)
d = boon.Demo(sys.argv[1])
print(d.match_id, d.map_name, d.total_clock_time)
print(d.available_datasets() if callable(d.available_datasets) else d.available_datasets)
for n in ("players","kills","urn","player_states"):
    v = getattr(d, n); v = v() if callable(v) else v
    print("=====", n, v.shape); print(v.columns); print(v.head(4))
