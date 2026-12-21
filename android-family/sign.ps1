function Invoke-AndroidCompiler {
  param([string]$Program,[string[]]$Parameters)
  & $Program @Parameters
  if ($LASTEXITCODE -ne 0) {throw "Derleme tamamlanamadı. $Program ($LASTEXITCODE)"}
}

# Anahtar parolası yalnız imzaya katılan alt sürece iletilir. Komut satırına ve günlüğe girmez.
function Invoke-AndroidSigner {
  param([string]$Program,[string[]]$Parameters,[byte[]]$Secret)
  $info = [Diagnostics.ProcessStartInfo]::new($Program)
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardError = $true
  $info.RedirectStandardOutput = $true
  foreach ($arg in $Parameters) { $info.ArgumentList.Add($arg) }
  $info.Environment['AILE_SIGNING_PASSWORD'] = [Convert]::ToBase64String($Secret)
  $child = [Diagnostics.Process]::Start($info)
  try {
    $errLog = $child.StandardError.ReadToEndAsync()
    $outLog = $child.StandardOutput.ReadToEndAsync()
    $child.WaitForExit()
    $msg = ($errLog.Result + $outLog.Result).Replace($info.Environment['AILE_SIGNING_PASSWORD'],'***')
    if ($child.ExitCode -ne 0) {throw "İmza işlemi tamamlanamadı. $Program $msg"}
    if ($msg) {Write-Host $msg.Trim()}
  } finally {
    $child.Dispose()
    $info.Environment.Remove('AILE_SIGNING_PASSWORD') | Out-Null
  }
}

function Write-VerifiedFamilyApk {
  $keys = Join-Path $env:LOCALAPPDATA 'YksimAile\signing'
  [IO.Directory]::CreateDirectory($keys) | Out-Null
  $store = Join-Path $keys 'yksimaile.p12'
  $vault = Join-Path $keys 'yksimaile.dpapi'
  $apk = Join-Path $target 'YKSIM-Aile.apk'
  $scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
  $secret = $null
  try {
    if (Test-Path -LiteralPath $vault) {
      if (-not (Test-Path -LiteralPath $store)) {throw 'Önceki APK imza anahtarı eksik.'}
      $secret = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($vault),$null,$scope)
    } else {
      if ((Test-Path -LiteralPath $store) -or (Test-Path -LiteralPath $apk)) {
        throw 'Önceki imza dosyaları eksik. Mevcut anahtarı korumak için yeni imza oluşturulmadı.'
      }
      $secret = [Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
      $wrapped = [Security.Cryptography.ProtectedData]::Protect($secret,$null,$scope)
      $output = [IO.File]::Open($vault,[IO.FileMode]::CreateNew)
      try { $output.Write($wrapped,0,$wrapped.Length) } finally { $output.Dispose() }
      Invoke-AndroidSigner "$bin\keytool.exe" @('-genkeypair','-alias','yksimaile','-storetype','PKCS12',
        '-keystore',$store,'-storepass:env','AILE_SIGNING_PASSWORD','-keyalg','RSA','-keysize','3072',
        '-validity','10950','-dname','CN=YKSIM Aile','-noprompt') $secret
    }
    Invoke-AndroidSigner "$bin\java.exe" @('-Dstdout.encoding=UTF-8','-Dstderr.encoding=UTF-8','-cp',"$stage;$bundle",'AndroidTools',$stage,$store,$apk) $secret
  } finally {
    if ($secret) { [Array]::Clear($secret,0,$secret.Length) }
  }
}
