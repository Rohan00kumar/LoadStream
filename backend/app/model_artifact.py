import json
import math
import os
from pathlib import Path


def model_version():
    path = os.getenv("LOADSTREAM_MODEL_PATH")
    if not path:
        return None
    try:
        file = Path(path)
        if file.stat().st_size > 65536:
            return None
        model = json.loads(file.read_text(encoding="utf-8"))
        version = model["version"]
        weights = model["weights"]
        if (model["format"] == "loadstream-ppo-linear-v1" and isinstance(version, str)
                and 0 < len(version) <= 64 and isinstance(weights, list) and len(weights) == 5
                and all(type(value) in (int, float) and math.isfinite(value) and abs(value) <= 100 for value in weights)):
            return version
    except (OSError, ValueError, KeyError, TypeError, OverflowError):
        pass
    return None
