# On-device speech recognition model (Radio tab)

`onnx-community/moonshine-tiny-ONNX` — ONNX export of **Moonshine Tiny** by Useful Sensors
(https://huggingface.co/UsefulSensors/moonshine-tiny), license **MIT**.

Copied here so the radio captions do not depend on Hugging Face being reachable
(it rate-limits browsers). `asr-worker.js` loads these files first and only falls
back to huggingface.co if they are missing.
