# AE Lab - deploy script. Chay: click phai vao file > Run with PowerShell, hoac trong terminal: powershell -ExecutionPolicy Bypass -File .\deploy.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Need($c, $hint) { if (-not (Get-Command $c -ErrorAction SilentlyContinue)) { Write-Host "Thieu '$c'. $hint" -ForegroundColor Red; exit 1 } }

Need git  "Cai Git: https://git-scm.com/download/win roi chay lai."
Need node "Cai Node.js LTS: https://nodejs.org roi chay lai."

Write-Host "`n[1/5] Git: tao commit dau tien" -ForegroundColor Cyan
if (-not (Test-Path .git)) { git init -b main | Out-Null }
git add -A
git -c user.name="AE Lab" -c user.email="ae-lab@users.noreply.github.com" commit -m "AE Lab: chon linh kien xe ESP32" 2>&1 | Out-Host

Write-Host "`n[2/5] GitHub: tao repo private" -ForegroundColor Cyan
if (Get-Command gh -ErrorAction SilentlyContinue) {
  gh auth status 2>$null; if ($LASTEXITCODE -ne 0) { gh auth login }
  gh repo create ae-lab --private --source . --remote origin --push
} else {
  Write-Host "Chua co GitHub CLI. Mo https://github.com/new , dat ten ae-lab, chon Private, KHONG tick README, bam Create." -ForegroundColor Yellow
  $url = Read-Host "Dan link repo (dang https://github.com/<ten>/ae-lab.git)"
  git remote add origin $url
  git push -u origin main
}

Write-Host "`n[3/5] Cloudflare: dang nhap (se mo trinh duyet)" -ForegroundColor Cyan
npx --yes wrangler login

Write-Host "`n[4/5] Dan key Gemini (lay o https://aistudio.google.com/apikey). Con tro se KHONG hien chu khi dan." -ForegroundColor Cyan
npx wrangler secret put GEMINI_API_KEY

Write-Host "`n[5/5] Deploy" -ForegroundColor Cyan
$out = npx wrangler deploy 2>&1 | Tee-Object -Variable log | Out-String
Write-Host $out
$m = [regex]::Match($out, 'https://[\w\-\.]+\.workers\.dev')
if ($m.Success) {
  $origin = $m.Value
  Write-Host "Web chay o: $origin" -ForegroundColor Green
  Add-Content -Path .\wrangler.toml -Value "ALLOWED_ORIGIN = `"$origin`""
  npx wrangler deploy | Out-Null
  git add -A; git -c user.name="AE Lab" -c user.email="ae-lab@users.noreply.github.com" commit -m "Khoa ALLOWED_ORIGIN" | Out-Null; git push | Out-Null
  Set-Content -Path .\WEB_URL.txt -Value $origin
  Write-Host "Da khoa Worker chi nhan yeu cau tu $origin" -ForegroundColor Green
} else { Write-Host "Khong tim thay link .workers.dev trong ket qua, hay copy link do tay." -ForegroundColor Yellow }
Write-Host "`nXong. Nhan Enter de dong."; Read-Host
