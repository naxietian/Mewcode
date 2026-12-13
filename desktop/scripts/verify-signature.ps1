# 校验 Windows 产物签名
# 退出码：0=Valid；2=NotSigned；1=无效/文件不存在
param(
    [Parameter(Mandatory = $true)][string]$Path
)

if (-not (Test-Path -LiteralPath $Path)) {
    Write-Output "MISSING: $Path"
    exit 1
}

$sig = Get-AuthenticodeSignature -LiteralPath $Path
switch ($sig.Status) {
    'Valid' {
        Write-Output "SIGNED: $Path"
        Write-Output ("  Subject: " + $sig.SignerCertificate.Subject)
        Write-Output ("  Timestamp: " + $sig.TimeStamperCertificate)
        exit 0
    }
    'NotSigned' {
        Write-Output "NOT_SIGNED: $Path"
        exit 2
    }
    default {
        Write-Output ("INVALID: status=" + $sig.Status + "; message=" + $sig.StatusMessage)
        exit 1
    }
}
