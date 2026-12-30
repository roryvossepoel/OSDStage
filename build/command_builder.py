"""Map commands to read-only views of the corresponding Builder components."""
import json
from pathlib import Path


def _catalog_targets():
    path = Path(__file__).resolve().parents[1] / 'metadata/builtins.json'
    packages = json.loads(path.read_text(encoding='utf-8-sig'))['Packages']
    targets = {package[field]: package['Id'] for package in packages
               for field in ('AddCommand', 'SyncCommand') if package.get(field)}
    # Split cards, commands sharing one component and repository package types.
    targets.update({
        'Add-OSDStageFile': 'Files',
        'Add-OSDStageDirectory': 'Folders',
        'Add-OSDStageStartPins': 'StartMenu',
        'Add-OSDStageTaskbarPins': 'Taskbar',
        'Add-OSDStageRegistryValue': 'RegistrySettings',
        **{'Add-OSDStage' + kind: kind
           for kind in ('Certificate', 'Font', 'Driver', 'Wallpaper', 'LockScreen')},
    })
    return targets


_COMPONENTS = _catalog_targets()


def catalog_key(name):
    return _COMPONENTS.get(name)


def builder_target(name):
    if name == 'Set-OSDStageConfiguration':
        return 'builder/#/start'
    key = catalog_key(name)
    return f'builder/#/browse/{key}' if key else None
