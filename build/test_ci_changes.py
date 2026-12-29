import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from ci_changes import changed_files, icon_only, main, site_only, validate_icons

SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M0 0h10v10z"/></svg>'


class ChangesTests(unittest.TestCase):
    def test_icon_edits_and_additions(self):
        self.assertTrue(icon_only([('M', 'metadata/icons/7zip.svg'), ('A', 'metadata/icons/new.svg')]))

    def test_site_only_changes_skip_module_validation(self):
        self.assertTrue(site_only([('M', 'site/assets/site.css'), ('A', 'site/new.html'), ('D', 'site/old.html')]))
        for changes in [[], [('M', 'site/index.html'), ('M', 'Public/Test.ps1')],
                        [('R', 'site/old.html')], [('M', 'README.md')]]:
            with self.subTest(changes=changes):
                self.assertFalse(site_only(changes))

    def test_website_build_and_test_files_skip_module_validation(self):
        for path in [
            'build/build_pages.py', 'build/test_pages.py', 'build/test_catalog.cjs',
            'build/test_builders.cjs', 'build/test_workspace.cjs',
            'build/test_project_files.cjs', 'build/test_project_browser.cjs',
            'build/test_workspace_browser.cjs', 'build/test_personalization_browser.cjs', 'build/test_workspace_code.cjs',
        ]:
            for status in ('A', 'M'):
                with self.subTest(path=path, status=status):
                    self.assertTrue(site_only([(status, path)]))
                    self.assertTrue(site_only([
                        ('M', 'site/builders/project.css'),
                        (status, path),
                        ('M', 'metadata/icons/windowsupdate.svg'),
                    ]))

    def test_website_fast_path_preserves_full_validation_for_other_changes(self):
        for change in [
            ('M', 'metadata/builtins.json'),
            ('M', 'Public/Get-OSDStage.ps1'),
            ('M', 'Runtime/Invoke-OSDStageRunner.ps1'),
            ('M', 'Tests/Terminology.Tests.ps1'),
            ('M', 'build/Build-Module.ps1'),
            ('M', 'build/Test-Module.ps1'),
            ('M', 'build/ci_changes.py'),
            ('M', 'build/test_ci_changes.py'),
            ('M', 'build/test_unknown.cjs'),
            ('M', '.github/workflows/pages.yml'),
            ('M', '.github/workflows/ci.yml'),
            ('D', 'build/test_workspace_browser.cjs'),
            ('T', 'site/assets/site.css'),
            ('D', 'metadata/icons/windowsupdate.svg'),
            ('M', 'metadata/icons/sub/icon.svg'),
        ]:
            with self.subTest(change=change):
                self.assertFalse(site_only([('M', 'site/index.html'), change]))
                self.assertFalse(icon_only([('M', 'site/index.html'), change]))

    def test_module_selection_for_website_regression_tests(self):
        cases = [
            ([('M', 'site/builders/project.css'), ('M', 'build/test_workspace_browser.cjs')], False),
            ([('M', 'site/builder/workspace.js'), ('M', 'build/test_workspace_browser.cjs')], False),
            ([('M', 'build/test_workspace_browser.cjs')], False),
            ([('M', 'metadata/icons/windowsupdate.svg'), ('M', 'site/index.html')], False),
            ([('M', 'site/builders/project.css'), ('M', 'metadata/builtins.json')], True),
            ([('M', 'site/builders/project.css'), ('M', 'Tests/Terminology.Tests.ps1')], True),
            ([], True),
        ]
        for changes, full in cases:
            with self.subTest(changes=changes), tempfile.TemporaryDirectory() as folder:
                event_path, output = Path(folder, 'event.json'), Path(folder, 'output')
                event_path.write_text('{}')
                with patch.dict(os.environ, GITHUB_EVENT_PATH=str(event_path), GITHUB_EVENT_NAME='pull_request', GITHUB_OUTPUT=str(output), GITHUB_STEP_SUMMARY=''), patch('ci_changes.changed_files', return_value=changes), patch('ci_changes.validate_icons', return_value=15):
                    main()
                self.assertEqual(output.read_text(), f'run_module={str(full).lower()}\n')

    def test_mixed_deleted_renamed_unknown_and_empty_changes_run_full(self):
        for changes in [[], [('D', 'metadata/icons/7zip.svg')], [('T', 'metadata/icons/7zip.svg')],
                        [('M', 'metadata/icons/7zip.svg'), ('M', 'Public/Test.ps1')],
                        [('M', 'metadata/builtins.json')], [('M', '.github/workflows/ci.yml')],
                        [('M', 'README.md')], [('M', 'metadata/icons/sub/icon.svg')],
                        [('D', 'metadata/icons/old.svg'), ('A', 'metadata/icons/new.svg')]]:
            with self.subTest(changes=changes):
                self.assertFalse(icon_only(changes))

    def test_manual_dispatch_runs_full(self):
        self.assertFalse(icon_only(changed_files('workflow_dispatch', {})))

    def test_push_diff_covers_multiple_commits(self):
        with tempfile.TemporaryDirectory() as folder:
            def git(*args):
                return subprocess.check_output(['git', '-C', folder, *args]).decode().strip()
            git('init', '-q'); git('config', 'user.email', 'ci@example.invalid'); git('config', 'user.name', 'CI')
            path = Path(folder, 'metadata/icons/7zip.svg'); path.parent.mkdir(parents=True); path.write_text(SVG)
            git('add', '.'); git('commit', '-qm', 'base'); base = git('rev-parse', 'HEAD')
            path.write_text(SVG + '\n'); git('commit', '-qam', 'icon'); icon_head = git('rev-parse', 'HEAD')
            Path(folder, 'module.ps1').write_text('Get-Date'); git('add', '.'); git('commit', '-qm', 'code')
            head = git('rev-parse', 'HEAD')
            with patch('ci_changes.git', side_effect=lambda *args: subprocess.check_output(['git', '-C', folder, *args])):
                self.assertTrue(icon_only(changed_files('push', {'before': base, 'after': icon_head})))
                self.assertFalse(icon_only(changed_files('push', {'before': base, 'after': head})))
                self.assertFalse(icon_only(changed_files('pull_request', {'pull_request': {'base': {'sha': base}, 'head': {'sha': head}}})))

    def test_missing_history_and_first_push_fall_back_to_full(self):
        for event in [{'before': '0' * 40, 'after': 'a' * 40}, {'before': 'a' * 40, 'after': 'b' * 40}]:
            with self.subTest(event=event), tempfile.TemporaryDirectory() as folder:
                event_path, output = Path(folder, 'event.json'), Path(folder, 'output')
                event_path.write_text(json.dumps(event))
                with patch.dict(os.environ, GITHUB_EVENT_PATH=str(event_path), GITHUB_EVENT_NAME='push', GITHUB_OUTPUT=str(output), GITHUB_STEP_SUMMARY=''), patch('ci_changes.git', side_effect=OSError('missing history')), patch('ci_changes.validate_icons', return_value=15):
                    main()
                self.assertEqual(output.read_text(), 'run_module=true\n')

    def test_valid_and_malformed_svg(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder, 'icon.svg'); path.write_text(SVG)
            self.assertEqual(validate_icons(Path(folder)), 1)
            path.write_text(SVG.replace('viewBox="0 0 64 64"', 'width="64px" height="64"'))
            self.assertEqual(validate_icons(Path(folder)), 1)
            for invalid in ['<svg', '<html/>', SVG.replace('0 0 64 64', '0 0 0 64'), SVG.replace('0 0 64 64', '0 0 NaN 64'), '<!DOCTYPE svg>' + SVG]:
                with self.subTest(invalid=invalid):
                    path.write_text(invalid)
                    with self.assertRaises(Exception):
                        validate_icons(Path(folder))


if __name__ == '__main__':
    unittest.main()
