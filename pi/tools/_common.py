import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from smartfarm.config import load  # noqa: E402

CFG = load(sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].endswith(".yaml") else "config.yaml")
