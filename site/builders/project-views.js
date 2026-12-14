for (const link of document.querySelectorAll('main [data-route]')) {
  link.setAttribute('href', '#/' + link.dataset.route);
  link.setAttribute('aria-haspopup', 'dialog');
}

const closeEditor = '<button type="button" class="dialog-close" aria-label="Close settings">×</button></div>';
const saveBar = (withDocumentation = false) => '<div class="dialog-actions">' + (withDocumentation ? '<a id="component-documentation" class="dialog-documentation" target="_blank" rel="noopener noreferrer" hidden>Documentation</a>' : '') + '<button type="button" class="project-action" data-cancel>Cancel</button><button type="button" class="project-action primary" id="commit"></button></div>';
const inlineEditors = {
  base: '<div class="dialog-head"><h2 tabindex="-1" id="editor-title">Deployment settings</h2>' + closeEditor +
    '<div class="dialog-body"><div id="base-form"></div><div class="project-messages" id="base-errors"></div><div id="base-removals" class="project-empty" role="status" hidden></div></div>' + saveBar(),
  component: '<div class="dialog-head"><img id="component-icon" alt="" width="32" height="32"><h2 tabindex="-1" id="component-title"></h2>' + closeEditor +
    '<div class="dialog-body"><p id="component-description"></p><div id="component-form"></div><div class="project-messages" id="component-errors"></div></div>' + saveBar(true)
};
