# On-device speech recognition model (Radio tab)

`onnx-community/moonshine-tiny-ONNX` — ONNX export of **Moonshine Tiny** by Useful Sensors
(https://huggingface.co/UsefulSensors/moonshine-tiny), license **MIT**.

Copied here so the radio captions do not depend on Hugging Face being reachable
(it rate-limits browsers). `asr-worker.js` loads these files first and only falls
back to huggingface.co if they are missing.

# Single-word recognition (Pronúncia page)

`onnx-community/whisper-base.en` — ONNX export of **Whisper base.en** by OpenAI
(https://huggingface.co/openai/whisper-base.en), license **MIT**.

Used by `speak-worker.js` only where the phone's own speech recognition is not
available (Edge, Chrome and Firefox on iPhone). Moonshine does not hear a word
said on its own; Whisper does.
