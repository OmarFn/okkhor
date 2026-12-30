# Voice model (model-bn, ~73 MB, not in git): SayedShaun/bangla-zipformer-onnx
# int8 files at pinned Hugging Face revision, SHA-256 verified by
# tools/check-build-files.js. License: CC BY-SA 4.0 (see model card).
param([string]$ZipPath)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
New-Item -ItemType Directory -Force "$root\model-bn" | Out-Null
if ($ZipPath) {
  Expand-Archive -Path $ZipPath -DestinationPath "$env:TEMP\okkhor-model" -Force
  $src = Get-ChildItem "$env:TEMP\okkhor-model" -Recurse -Directory -Filter model-bn | Select-Object -First 1
  if (-not $src) { throw 'model-bn folder not found in zip' }
  Copy-Item "$($src.FullName)\*" "$root\model-bn\" -Force
} else {
  $rev = 'd3698b7410692c27d99592235fca2bfa824d0940'
  $base = "https://huggingface.co/SayedShaun/bangla-zipformer-onnx/resolve/$rev"
  Invoke-WebRequest "$base/int8/encoder.onnx" -OutFile "$root\model-bn\encoder.onnx"
  Invoke-WebRequest "$base/int8/decoder.onnx" -OutFile "$root\model-bn\decoder.onnx"
  Invoke-WebRequest "$base/int8/joiner.onnx"  -OutFile "$root\model-bn\joiner.onnx"
  Invoke-WebRequest "$base/tokens.txt"        -OutFile "$root\model-bn\tokens.txt"
}
node "$root\tools\check-build-files.js"
