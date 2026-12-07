$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    function Compose {
        & docker compose -p school-gate-portfolio @args
        if ($LASTEXITCODE -ne 0) { throw "Docker Compose failed: $args" }
    }
    function Check {
        Compose exec -T relay node check.mjs @args
    }
    function Add-Passage($Direction, $Card, [switch]$Drop) {
        $command = @('enqueue', $Direction, $Card)
        if ($Drop) { $command += '--drop-reply' }
        $id = (Compose exec -T device gate-device @command | Select-Object -Last 1).Trim()
        if ($id -notmatch '^[0-9a-f-]{36}$') { throw "Invalid simulator event ID: $id" }
        $id
    }
    function Wait-Queue {
        $deadline = (Get-Date).AddSeconds(45)
        do {
            if ((Compose exec -T device gate-device pending | Select-Object -Last 1).Trim() -eq '0') { return }
            Start-Sleep -Milliseconds 500
        } while ((Get-Date) -lt $deadline)
        throw 'Queue still contains unacknowledged passages.'
    }

    Check ready
    Wait-Queue
    $normal = Add-Passage ENTRY DEMO-CARD-001
    Check present $normal
    Wait-Queue

    Compose stop -t 5 relay
    try {
        $first = Add-Passage ENTRY DEMO-CARD-002
        $second = Add-Passage EXIT DEMO-CARD-003
        Compose restart -t 5 device
        $pending = (Compose exec -T device gate-device pending | Select-Object -Last 1).Trim()
        if ($pending -ne '2') { throw "Expected 2 events after restart, got $pending." }
        $sql = "SELECT count(*) FROM passages WHERE event_id IN ('$first','$second')"
        $undelivered = (Compose exec -T db psql -U gate -d gate -Atc $sql | Select-Object -Last 1).Trim()
        if ($undelivered -ne '0') { throw 'Offline events arrived before restoring connectivity.' }
        Write-Output "PASS persist offline after restart $first $second"
    } finally {
        Compose start relay
    }
    Check present $first $second
    Wait-Queue

    $lost = Add-Passage ENTRY DEMO-CARD-004 -Drop
    Check present $lost
    Wait-Queue
    Check trace $lost
    Check parallel
} finally {
    Pop-Location
}
