function Add-OSDStage {
    [CmdletBinding(SupportsShouldProcess)]
    param(
        [Parameter(Mandatory, Position=0, ValueFromPipeline, ValueFromPipelineByPropertyName)]
        [Alias('Id')]
        [string[]]$Name,
        [string]$WindowsPath,
        [switch]$SkipCacheRefresh
    )

    begin {
        Assert-OSDStageSourceEnabled -Source Repository
        $requested=[System.Collections.Generic.List[string]]::new()
    }
    process { foreach($item in $Name){ if(-not [string]::IsNullOrWhiteSpace($item)){ $requested.Add($item) } } }
    end {
        $apps=@($requested | Select-Object -Unique)
        if($apps.Count -eq 0){throw 'No apps were supplied.'}

        Assert-OSDStageRepositorySelection -Name $apps
        if ($PSCmdlet.ShouldProcess(($apps -join ', '), 'Stage repository packages for SetupComplete')) {
            Save-OSDStageRepositorySelection -Apps $apps -ImageSelection $null -WindowsPath $WindowsPath -SkipCacheRefresh:$SkipCacheRefresh -Confirm:$false
        }
    }
}
