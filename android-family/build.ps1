#Requires -Version 7.2
param(
  [Parameter(Mandatory)][string]$WorkDir,
  [string]$Jdk="$env:LOCALAPPDATA\YksPusula\android-tools\jdk-21.0.13.1+2",
  [string]$Platform="$env:LOCALAPPDATA\YksPusula\android-tools\android.jar",
  [string]$Toolchain="$env:ProgramFiles\dotnet\packs\Microsoft.Android.Sdk.Windows\36.1.118\tools"
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. "$PSScriptRoot\sign.ps1"
$bin=Join-Path $Jdk 'bin'
$aapt=Join-Path $Toolchain 'aapt2.exe'
$bundle=Join-Path $Toolchain 'bundletool.jar'
$stage=Join-Path ([IO.Path]::GetFullPath($WorkDir)) ('apk-'+[guid]::NewGuid().ToString('N'))
$target=Join-Path (Split-Path -Parent $PSScriptRoot) 'public\aile'
foreach($d in @('gen','classes','assets','res')){[IO.Directory]::CreateDirectory("$stage\$d")|Out-Null}
Copy-Item -Path "$PSScriptRoot\res\*" -Destination "$stage\res" -Recurse
[IO.Directory]::CreateDirectory("$stage\res\drawable-xxxhdpi")|Out-Null
Copy-Item -LiteralPath "$target\kumbara.png" -Destination "$stage\res\drawable-xxxhdpi\kumbara.png"
$zxing=Join-Path $WorkDir 'core.jar'
if(!(Test-Path -LiteralPath $zxing)){
  Invoke-WebRequest -Uri 'https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar' -OutFile $zxing
}
if((Get-FileHash $zxing).Hash -ne '8D8064C1636FDAEF7189DD9055C7D59950A8940A12F2293956446EC3C109FD82'){throw 'ZXing Core 3.5.3 özeti geçersiz.'}
Copy-Item -LiteralPath "$PSScriptRoot\NOTICE.txt" -Destination "$stage\assets\NOTICE.txt"
Invoke-AndroidCompiler $aapt @('compile','--dir',"$stage\res",'-o',"$stage\res.zip")
Invoke-AndroidCompiler $aapt @('link','-I',$Platform,'--manifest',"$PSScriptRoot\AndroidManifest.xml",'-A',"$stage\assets",'--java',"$stage\gen",'-o',"$stage\linked.apk","$stage\res.zip")
$files=@(Get-ChildItem -LiteralPath "$PSScriptRoot\src","$stage\gen" -Recurse -Filter '*.java' -File | Select-Object -ExpandProperty FullName)
Invoke-AndroidCompiler "$bin\javac.exe" (@('-source','8','-target','8','-encoding','UTF-8','-proc:none','-Xlint:-options','-classpath',"$Platform;$zxing",'-d',"$stage\classes")+$files)
Invoke-AndroidCompiler "$bin\jar.exe" @('--create','--file',"$stage\code.jar",'-C',"$stage\classes",'.')
Invoke-AndroidCompiler "$bin\java.exe" @('-cp',"$Toolchain\r8.jar",'com.android.tools.r8.D8','--release','--min-api','26','--lib',$Platform,'--output',$stage,"$stage\code.jar",$zxing)
Invoke-AndroidCompiler "$bin\javac.exe" @('-encoding','UTF-8','-proc:none','-cp',$bundle,'-d',$stage,"$PSScriptRoot\AndroidTools.java")
Write-VerifiedFamilyApk
$apk=Join-Path $stage 'YKSIM-Aile.apk'
$badging=Invoke-AndroidCompiler $aapt @('dump','badging',$apk)
foreach($pattern in @("package: name='tr.yksim.aile'","minSdkVersion:'26'","targetSdkVersion:'35'","launchable-activity: name='tr.yksim.aile.MainActivity'")){
  if(!($badging -match [regex]::Escape($pattern))){throw "APK hatası $pattern"}
}
Copy-Item -LiteralPath $apk -Destination "$target\YKSIM-Aile.apk" -Force
Get-FileHash $apk
