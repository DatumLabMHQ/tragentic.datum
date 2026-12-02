"""Runs the notebook's code cells in order, the way Colab would, and reports each one.

    python3 scripts/run-notebook.py                 against the treasurer's own address
    python3 scripts/run-notebook.py 0xSomeAddress   against another Base Sepolia address, to test the parsing
"""
import json, sys, pathlib

nb = json.loads((pathlib.Path(__file__).resolve().parent.parent / "notebooks" / "treasurer_trail.ipynb").read_text())
override = sys.argv[1] if len(sys.argv) > 1 else None
try:
    import matplotlib
    matplotlib.use("Agg")
except ImportError:
    print("matplotlib is not installed here, so the plot cell is only checked up to the plot call")
env = {}
n = 0
for cell in nb["cells"]:
    if cell["cell_type"] != "code":
        continue
    n += 1
    src = "".join(cell["source"])
    if override:
        import re
        src = re.sub(r'^AGENT = "0x[0-9a-fA-F]{40}"', f'AGENT = "{override}"', src, flags=re.M)
    lines = [l for l in src.split("\n") if not l.startswith(("!", "%"))]
    last = lines[-1] if lines else ""
    try:
        if last and not last.startswith((" ", "#", "print", ")", "else", "ax.", "except")) and "=" not in last.split("(")[0]:
            exec("\n".join(lines[:-1]), env)
            value = eval(last, env)
            print(f"--- cell {n} ok\n{value}\n")
        else:
            exec("\n".join(lines), env)
            print(f"--- cell {n} ok\n")
    except Exception as e:
        print(f"--- cell {n} FAILED: {type(e).__name__}: {e}")
        sys.exit(1)
print("All code cells ran.")
