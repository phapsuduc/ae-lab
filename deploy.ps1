# AE Lab - deploy script (lan dau). Chay: click phai vao file > Run with PowerShell, hoac trong terminal: powershell -ExecutionPolicy Bypass -File .\deploy.ps1
# Chay lai duoc: buoc nao da xong thi bo qua. Script khong tu commit/push sau lan dau.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Stop-Script($msg) { Write-Host $msg -ForegroundColor Red; Read-Host "Nhan Enter de dong" | Out-Null; exit 1 }
function Need($c, $hint) { if (-not (Get-Command $c -ErrorAction SilentlyContinue)) { Stop-Script "Thieu '$c'. $hint" } }
# Lenh ngoai (git, gh, npx) loi thi PowerShell khong tu dung, phai kiem ma thoat
function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { Stop-Script "Loi o buoc: $what (ma thoat $LASTEXITCODE). Da dung, chua lam cac buoc sau." } }
# Chay lenh ma loi/canh bao in ra stderr khong lam dung script (PowerShell 5.1 coi stderr da chuyen huong la loi)
function Invoke-Quiet([scriptblock]$cmd) { $ErrorActionPreference = 'Continue'; & $cmd 2>&1 | ForEach-Object { "$_" } }

Need git  "Cai Git: https://git-scm.com/download/win roi chay lai."
Need node "Cai Node.js LTS: https://nodejs.org roi chay lai."

Write-Host "`n[1/5] Git: tao commit dau tien" -ForegroundColor Cyan
if (-not (Test-Path .git)) { git init -b main | Out-Null; Assert-Ok "git init" }
Invoke-Quiet { git rev-parse --verify -q HEAD } | Out-Null
if ($LASTEXITCODE -ne 0) {
  git add -A; Assert-Ok "git add"
  git -c user.name="AE Lab" -c user.email="ae-lab@users.noreply.github.com" commit -q -m "AE Lab: chon linh kien xe ESP32"; Assert-Ok "git commit"
} else { Write-Host "Repo da co commit, bo qua." }

Write-Host "`n[2/5] GitHub: tao repo private" -ForegroundColor Cyan
Invoke-Quiet { git remote get-url origin } | Out-Null
if ($LASTEXITCODE -eq 0) {
  Write-Host "Da co remote origin, bo qua."
} elseif (Get-Command gh -ErrorAction SilentlyContinue) {
  Invoke-Quiet { gh auth status } | Out-Host
  if ($LASTEXITCODE -ne 0) { gh auth login; Assert-Ok "gh auth login" }
  gh repo create ae-lab --private --source . --remote origin --push; Assert-Ok "gh repo create"
} else {
  Write-Host "Chua co GitHub CLI. Mo https://github.com/new , dat ten ae-lab, chon Private, KHONG tick README, bam Create." -ForegroundColor Yellow
  $url = Read-Host "Dan link repo (dang https://github.com/<ten>/ae-lab.git)"
  git remote add origin $url; Assert-Ok "git remote add"
  git push -u origin main; Assert-Ok "git push"
}

Write-Host "`n[3/5] Cloudflare: dang nhap (se mo trinh duyet)" -ForegroundColor Cyan
npx --yes wrangler@4 login; Assert-Ok "wrangler login"

Write-Host "`n[4/5] Dan key Gemini (lay o https://aistudio.google.com/apikey). Con tro se KHONG hien chu khi dan." -ForegroundColor Cyan
npx --yes wrangler@4 secret put GEMINI_API_KEY; Assert-Ok "wrangler secret put"

Write-Host "`n[5/5] Deploy" -ForegroundColor Cyan
$out = (Invoke-Quiet { npx --yes wrangler@4 deploy }) -join "`n"
$code = $LASTEXITCODE
Write-Host $out
if ($code -ne 0) { Stop-Script "Deploy loi (ma thoat $code)." }
$m = [regex]::Match($out, 'https://[\w\-\.]+\.workers\.dev')
if (-not $m.Success) {
  Write-Host "Khong tim thay link .workers.dev trong ket qua, hay copy link do vao ALLOWED_ORIGIN trong wrangler.toml." -ForegroundColor Yellow
} else {
  $origin = $m.Value
  Write-Host "Web chay o: $origin" -ForegroundColor Green
  Set-Content -Path .\WEB_URL.txt -Value $origin
  # Sua dung dong ALLOWED_ORIGIN san co; them dong thu hai thi file cau hinh hong
  $toml = Join-Path $PSScriptRoot 'wrangler.toml'
  $old = [IO.File]::ReadAllText($toml)
  $line = "ALLOWED_ORIGIN = `"$origin`""
  if ($old -match '(?m)^ALLOWED_ORIGIN[ \t]*=') { $new = [regex]::Replace($old, '(?m)^ALLOWED_ORIGIN[ \t]*=[^\r\n]*', $line) }
  elseif ($old -match '(?m)^\[vars\][ \t]*\r?$') { $new = [regex]::Replace($old, '(?m)^\[vars\][ \t]*(?=\r?$)', "[vars]`n$line") }
  else { $new = $old.TrimEnd() + "`n`n[vars]`n$line`n" }
  if ($new -ceq $old) {
    Write-Host "ALLOWED_ORIGIN da dung, khong can deploy lai." -ForegroundColor Green
  } else {
    [IO.File]::WriteAllText($toml, $new, (New-Object Text.UTF8Encoding $false))
    npx --yes wrangler@4 deploy | Out-Null; Assert-Ok "deploy lai sau khi khoa ALLOWED_ORIGIN"
    Write-Host "Da khoa Worker chi nhan yeu cau tu $origin" -ForegroundColor Green
    Write-Host "wrangler.toml vua thay doi: xem lai (git diff), roi commit va push. Push len main la tu deploy." -ForegroundColor Yellow
  }
}
Write-Host "`nXong. Nhan Enter de dong."; Read-Host | Out-Null
