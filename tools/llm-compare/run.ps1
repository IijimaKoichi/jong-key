# 実況の比べを回す（TBD-011）。鍵を聞いて、このスクリプトの中だけで使い、終わったら消す。
# 使い方: このフォルダで  ./run.ps1  。鍵を聞かれたら貼り付けて Enter。その社を飛ばすなら何も入れずに Enter
Set-Location $PSScriptRoot

$names = [ordered]@{
  'ANTHROPIC_API_KEY' = 'Anthropic（Claude）の鍵'
  'OPENAI_API_KEY'    = 'OpenAI（GPT）の鍵'
}

foreach ($name in $names.Keys) {
  $value = Read-Host $names[$name] -MaskInput
  if ($value) {
    Set-Item -Path "Env:$name" -Value $value.Trim()
  } else {
    Remove-Item -Path "Env:$name" -ErrorAction SilentlyContinue
  }
}
Remove-Item -Path Env:GEMINI_API_KEY -ErrorAction SilentlyContinue

try {
  if (-not (Test-Path node_modules)) { npm install --no-audit --no-fund }
  node compare.mjs
} finally {
  foreach ($name in $names.Keys) { Remove-Item -Path "Env:$name" -ErrorAction SilentlyContinue }
  Write-Host '鍵はこのターミナルから消した。終わったら「回した」と知らせてください。'
}
