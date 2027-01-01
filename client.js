// dsh-skills-studio browser client half — hand-written in the DeepSeek Harness
// ModuleLoader format (no bundler needed). Declared via package.json `dsh.client`
// and exported as `./client`; the harness serves this file and registers it.
//
// UI: a "Skills" page in Settings (`settings.section`, id `skills`, order 40).
//   - Installed: every skill discovered in the local skill roots, grouped by root,
//     with a monogram row per skill, writable-only Edit/Delete, a conflict banner
//     above the list, search, and a stat strip.
//   - Available: configured skill libraries (Install / Update / Installed, force
//     install for shadowing conflicts) plus a read-only "From plugins" catalog.
//   - Add/Edit: inline editor card with debounced live /validate, field errors,
//     blocking-conflict handling, a force-save limited to duplicate/alias
//     conflicts, and a status line reporting whether agents can see the skill.
//
// Rules honoured here (see CONTRACT.md "Client UI"):
//   - inject = ['slots']; every other service is read through ctx.get() and
//     null-checked. Reading a non-injected service as a property throws, so this
//     file never reads the locale or sessions services as properties.
//   - One <style> element injected via ctx.effect (classes prefixed dsm-, all
//     selectors scoped under .dsm-root). Host theme tokens only; light and dark
//     are both served by the tokens.
//   - The API is same-origin fetch against `/skills-studio` with
//     credentials: 'same-origin'. Non-2xx JSON envelopes are parsed regardless of
//     response.ok so validation errors/conflicts reach the form.
//   - All visible copy (including aria labels) comes from the en/zh dictionaries.
window.__ModuleLoader__.load({
  id: 'dsh-skills-studio',
  factory: function (require) {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    var React = require('react')
    var h = React.createElement
    // The My Plugins right-hand version rail has no slot; the VersionRail helper
    // portals the card into the native `[data-package-info]` rail with react-dom.
    var ReactDOM = require('react-dom')

    var name = 'skills-studio-client'
    var inject = ['slots']
    // The settings locale namespace. Declared on the slot registration only when
    // the host installed a locale face; the dictionaries are registered there too.
    var NS = 'settings.skills'
    var API_BASE = '/skills-studio'
    var VERSION_ENDPOINT = '/skills-studio/version'
    var PACKAGE_NAME = 'dsh-skills-studio'
    var STYLE_ID = 'dsm-styles'
    var VALIDATE_DEBOUNCE_MS = 350
    var NAME_MAX = 64
    var DESCRIPTION_MAX = 1024
    var WHEN_MAX = 512
    var FORCEABLE_CONFLICTS = { 'duplicate-name': true, 'alias-collision': true }

    // -----------------------------------------------------------------------
    // Dictionaries — every visible string, including aria labels, lives here.
    // `en` is also the fallback used when the host supplies no locale service.
    // -----------------------------------------------------------------------
    var en = {
      'section.label': 'Skills',
      'section.eyebrow': 'Agent skills',
      'section.subtitle': 'Install, add, edit, and validate the skills agents can load.',

      'stats.installed': 'Installed',
      'stats.available': 'Available',
      'stats.conflicts': 'Conflicts',

      'action.add': 'Add skill',
      'action.refresh': 'Refresh',
      'action.retry': 'Retry',
      'action.cancel': 'Cancel',
      'action.save': 'Save',
      'action.saving': 'Saving…',
      'action.edit': 'Edit',
      'action.reload': 'Reload from disk',
      'action.delete': 'Delete',
      'action.deleting': 'Deleting…',
      'action.install': 'Install',
      'action.installing': 'Installing…',
      'action.update': 'Update',
      'action.replace': 'Replace',
      'action.replacing': 'Replacing…',
      'action.installAnyway': 'Install anyway',
      'action.dismiss': 'Dismiss',
      'action.clearSearch': 'Clear search',
      'action.view': 'View',
      'action.restore': 'Restore',
      'action.restoring': 'Restoring…',
      'action.deleteShadowed': 'Delete shadowed copy',
      'action.applySelected': 'Install selected',
      'action.clearSelection': 'Clear selection',
      'action.saveResource': 'Save resource',
      'action.savingResource': 'Saving…',
      'action.deleteResource': 'Delete resource',
      'action.createResource': 'Create',
      'action.closeViewer': 'Close',
      'action.showDiff': 'Show changes',
      'action.hideDiff': 'Hide changes',
      'action.selectAll': 'Select all',
      'action.restoreNow': 'Replace and restore',
      'action.updateAll': 'Update all',

      'tab.installed': 'Installed',
      'tab.available': 'Available',

      'search.label': 'Search skills',
      'search.placeholder': 'Search name, description, or when to use',

      'search.empty': 'No skills match your search.',
      'search.emptyHint': 'Try a different name, or clear the search.',

      'loading': 'Loading skills…',
      'refreshing': 'Refreshing…',

      'error.title': 'Could not load skills',
      'error.load': 'The skills API did not return the expected state.',
      'error.http': 'The skills API returned HTTP {status}.',
      'error.network': 'The request failed before it reached the skills API.',
      'error.saveFailed': 'The skill could not be saved.',
      'error.deleteFailed': 'The skill could not be deleted.',
      'error.installFailed': 'The skill could not be installed.',
      'error.loadSkill': 'This skill could not be read from disk.',
      'error.action': 'The action failed.',

      'empty.installed': 'No skills found in the scanned roots.',
      'empty.installedHint': 'Add a skill, or install one from the Available tab.',

      'badge.bundle': 'bundle',
      'badge.flat': 'flat',
      'badge.model': 'model',
      'badge.user': 'user',
      'badge.hidden': 'hidden',
      'badge.rank': 'rank {rank}',
      'badge.conflict': 'conflict',
      'badge.invalid': 'invalid',
      'badge.update': 'update',
      'badge.installed': 'installed',
      'badge.readonly': 'Read-only',
      'badge.served': 'Served',
      'badge.winner': 'Winner',
      'badge.shadowed': 'Shadowed',
      'badge.aliased': 'Alias',
      'badge.resources': '{count} resources',
      'badge.resourcesOne': '{count} resource',
      'badge.dirty': 'Unsaved',

      'row.noDescription': 'No description.',

      'filter.label': 'Filter',
      'filter.all': 'All',
      'filter.shadowed': 'Shadowed',
      'filter.served': 'Served',
      'filter.invalid': 'Invalid',
      'filter.writable': 'Writable',
      'filter.root': 'Root',
      'filter.allRoots': 'All roots',
      'sort.label': 'Sort',
      'sort.name': 'Name',
      'sort.updated': 'Last modified',
      'resolution.hostScopeUnknown': 'The host-scope catalog cannot see the session roots, so served status is unknown here.',
      'resolution.shadowedHint': 'Shadowed by {winner} in {root}.',
      'resolution.aliasHint': 'Same entry name in {count} formats.',
      'filter.empty': 'No skills match these filters.',
      'filter.emptyHint': 'Change the filter or clear the search.',

      'conflict.title': 'Skill conflicts',
      'conflict.hint': 'These skills shadow each other, so agents may load the wrong one.',
      'conflict.error': 'Error',
      'conflict.warning': 'Warning',
      'conflict.kind.duplicate': 'Duplicate name',
      'conflict.kind.alias': 'Alias collision',
      'conflict.kind.overlap': 'Description overlap',
      'conflict.entries': 'In {roots}',
      'conflict.sharedWords': 'Shared words: {words}',

      'available.libraries': 'Libraries',
      'available.librariesHint': 'Skill packs configured for this plugin.',
      'available.plugins': 'From plugins',
      'available.pluginsHint': 'Skills served by installed plugins — read-only here.',
      'available.pluginsHostScope': 'The host-scope registry cannot verify a session catalog; local skill changes reach agents on their next step through the filesystem provider.',
      'available.emptyTitle': 'Nothing available yet',
      'available.emptyBody': 'Add a skill-pack directory to the plugin libraries config to install skills from it.',
      'available.libraryMissing': 'Library path not found: {path}',
      'available.libraryMissingBadge': 'missing',
      'available.libraryEmpty': 'No skills were found in this library.',
      'available.pluginsEmpty': 'All plugin skills are already on disk.',
      'available.catalogUnavailable': 'The live skill catalog is unavailable.',
      'available.installedIn': 'in {root}',
      'available.confirmUpdate': 'This replaces the installed copy.',
      'available.confirmUpdateResources': 'This replaces the installed copy, including its resources.',
      'updateDiff.title': 'Changes in this update',
      'updateDiff.loading': 'Loading the update diff…',
      'updateDiff.error': 'Could not load the update diff.',
      'updateDiff.none': 'No text changes in SKILL.md; resources may differ.',
      'updateDiff.resourcesOnly': 'Resource files change in this update.',
      'updateDiff.summary': '{added} added, {removed} removed',
      'updateDiff.truncated': 'The change is too large to show line by line.',
      'updateDiff.added': 'Added',
      'updateDiff.removed': 'Removed',
      'updateDiff.unchanged': 'Unchanged',
      'updateDiff.resources': 'Resource changes',
      'updateDiff.formatChange': 'Format changes: {from} → {to}',
      'available.filter.label': 'Show',
      'available.filter.all': 'All',
      'available.filter.updates': 'Updates',
      'available.filter.installable': 'Installable',
      'available.filter.invalid': 'Invalid',
      'available.filter.library': 'Library',
      'available.filter.allLibraries': 'All libraries',
      'available.invalidHint': 'This entry has invalid frontmatter and cannot be installed.',
      'available.invalidErrors': '{count} validation errors',
      'available.selectRow': 'Select {name} for install',
      'available.selectAll': 'Select all installable entries in {library}',
      'available.bulkSummary': 'Installed {ok} of {count}; {failed} failed.',
      'available.bulkDone': 'Installed {ok} of {count}.',
      'available.bulkNone': 'Select at least one entry.',
      'available.bulkFailed': '{count} failed.',
      'available.bulkResults': 'Install results',
      'available.bulkHint': 'Select installable entries to install them together.',
      'available.resourcesSummary': '{count} resources',
      'available.resourceSize': '{size}',
      'available.invalidBadge': 'invalid',
      'available.installConflict': 'A read-only root already has this name, so the installed copy will be shadowed.',
      'available.count': '{count} skills',
      'available.countOne': '{count} skill',
      'catalog.provider': 'via {provider}',

      'editor.newTitle': 'Add a skill',
      'editor.editTitle': 'Edit skill',
      'editor.newSubtitle': 'Writes a SKILL.md into the writable root.',
      'editor.editSubtitle': 'Saves atomically; external edits are never silently overwritten.',
      'editor.loading': 'Reading this skill…',
      'editor.errorsTitle': 'Errors',
      'editor.conflictsTitle': 'Blocking conflicts',
      'editor.warningsTitle': 'Warnings',
      'editor.forceOnly': 'Only duplicate-name or alias-collision conflicts can be forced.',
      'editor.noWritableRoots': 'No writable skill root is configured, so skills cannot be created here.',
      'editor.fixErrors': 'Fix the errors below before saving.',
      'editor.checking': 'Checking…',
      'editor.valid': 'Looks good.',
      'editor.invalid': 'Not ready to save.',
      'viewer.title': 'Skill details',
      'viewer.reading': 'Reading this skill…',
      'viewer.loadError': 'This skill could not be read from disk.',
      'viewer.error.http': 'The skills API returned HTTP {status}.',
      'viewer.whenToUse': 'When to use',
      'viewer.instructions': 'Instructions',
      'viewer.metadata': 'Details',
      'viewer.path': 'Path',
      'viewer.size': 'Size',
      'viewer.updated': 'Updated',
      'viewer.sha': 'SHA-256',
      'viewer.resources': 'Resources',
      'viewer.noBody': 'No instruction body.',
      'viewer.invalidNotice': 'This skill has validation errors; agents may not load it.',
      'viewer.readonlyNote': 'Read-only view. Edit is available for writable roots.',
      'resources.title': 'Bundle resources',
      'resources.hint': 'Text files under references, scripts, and assets.',
      'resources.empty': 'This bundle has no editable resource files yet.',
      'resources.select': 'Select a resource to edit.',
      'resources.newPath': 'New resource path',
      'resources.newPathPlaceholder': 'references/example.md',
      'resources.contents': 'Contents of {file}',
      'resources.dirty': 'Unsaved',
      'resources.dirtyHint': 'Saves use the loaded SHA-256, so external edits are never overwritten.',
      'resources.saved': 'Saved {file}.',
      'resources.deleted': 'Deleted {file}.',
      'resources.loadError': 'The resource could not be read.',
      'resources.saveError': 'The resource could not be saved.',
      'resources.deleteError': 'The resource could not be deleted.',
      'resources.deleteConfirm': 'Delete {file} from this bundle?',
      'resources.tooLarge': 'This file is too large to edit here.',
      'resources.binary': 'This file is not a text resource.',
      'resources.loading': 'Reading {file}…',
      'bundle.show': 'Bundle contents',
      'bundle.summary': '{count} files · {size}',
      'bundle.skipped': 'Skipped: {symlinks} symlinks, {hidden} hidden, {special} special.',
      'bundle.truncated': 'The file list is truncated; some files are not shown.',
      'bundle.trust': 'Only regular files are installed. Symlinks, hidden files, and special files are skipped.',
      'bundle.empty': 'No resource files.',
      'trash.title': 'Trash and previous versions',
      'trash.hint': 'Deleted, updated, and replaced copies stay recoverable inside this root.',
      'trash.empty': 'Nothing in the trash yet.',
      'trash.restore': 'Restore {name}',
      'trash.confirmTitle': 'Replace the current copy?',
      'trash.confirmText': 'A skill still exists at {path}. Restoring replaces it; the current copy is archived first.',
      'trash.reason.delete': 'Deleted',
      'trash.reason.update': 'Previous version',
      'trash.reason.installUpdate': 'Replaced by install',
      'trash.restored': 'Restored {name}.',
      'trash.failed': 'Could not restore {name}.',
      'trash.loadAgain': 'Refresh',
      'trash.show': 'Show trash ({count})',
      'trash.hide': 'Hide trash',

      'field.name': 'Name',
      'field.nameHint': 'Lowercase letters, digits, and single dashes.',
      'field.nameLocked': 'The name of an existing skill cannot be changed.',
      'field.description': 'Description',
      'field.descriptionHint': 'What the skill does. Agents read this to decide whether to load it.',
      'field.descriptionPlaceholder': 'Describe what this skill helps agents do.',
      'field.whenToUse': 'When to use (optional)',
      'field.whenToUseHint': 'Situations or prompts that should trigger this skill.',
      'field.whenToUsePlaceholder': 'Use when…',
      'field.body': 'Instructions (Markdown)',
      'field.bodyHint': 'The instruction body. Leave empty to write frontmatter only.',
      'field.bodyPlaceholder': 'Write the skill instructions here.',
      'field.root': 'Root',
      'field.kind': 'Format',
      'field.kindHint': 'Bundle folders can ship resources; flat files are a single Markdown file.',
      'field.kindBundle': 'Bundle folder',
      'field.kindFlat': 'Single file',
      'field.invocation': 'Invocation',
      'field.modelInvocable': 'Model can invoke this skill',
      'field.userInvocable': 'User can invoke this skill',
      'field.force': 'Save even though another skill uses this name',
      'field.forceHint': 'The other copies stay on disk; the lower rank wins.',
      'field.counter': '{current} / {max}',

      'status.saved': 'Saved · agents can see it now.',
      'status.savedNotVisible': "Saved, but the agent catalog hasn't shown it yet; it can take a moment.",
      'status.savedNoRegistry': 'Saved · the host cannot observe the session catalog from here. The filesystem provider watches this root, so agents pick it up on their next step.',
      'status.savedWithConflicts': 'Saved, but other copies with this name remain on disk; only the lowest rank wins.',
      'status.installedWithConflicts': 'Installed "{name}", but another copy with this name remains on disk; only the lowest rank wins.',
      'status.refreshed': 'Refreshed.',
      'status.deleted': 'Deleted "{name}".',
      'status.installed': 'Installed "{name}".',
      'status.updated': 'Updated "{name}".',

      'delete.confirm': 'Delete "{name}"? This removes the file(s).',

      'aria.section': 'Skills',
      'aria.summary': 'Skills summary',
      'aria.views': 'Skill views',
      'aria.add': 'Add a new skill',
      'aria.refresh': 'Refresh skills',
      'aria.edit': 'Edit {name}',
      'aria.delete': 'Delete {name}',
      'aria.view': 'View {name}',
      'aria.deleteShadowed': 'Delete shadowed copy of {name}',
      'aria.install': 'Install {name}',
      'aria.update': 'Update {name}',
      'aria.installAnyway': 'Install {name} anyway',
      'aria.dismiss': 'Dismiss message',
      'aria.library': 'Library {label}',
      'aria.deleteConfirmActions': 'Delete confirmation for {name}',
      'aria.confirmDelete': 'Confirm deleting {name}',
      'aria.updateConfirmActions': 'Update confirmation for {name}',

      'summary': 'Manage installed skills, libraries, and version status.',
      'versionTitle': 'Version information',
      'versionRailTitle': 'Latest release',
      'versionCheck': 'Check again',
      'versionChecking': 'Checking…',
      'versionUpToDate': 'Up to date',
      'versionAvailable': 'Update available: {version}',
      'versionAhead': 'Ahead of npm',
      'versionAheadDetail': 'This local copy ({current}) is newer than the latest release ({latest}).',
      'versionUnpublished': 'Not published on npm',
      'versionUnpublishedDetail': 'There is no release to compare with this build.',
      'versionUnreachable': 'Couldn’t check for updates',
      'versionUnreachableDetail': 'The npm registry could not be reached. Try again later.',
      'versionUnknown': 'Couldn’t compare versions',
      'versionUnknownDetail': 'Installed {current}, latest {latest}.',
      'versionLastChecked': 'Last checked at {time}',
      'versionCurrent': 'Current version',
      'versionLatest': 'Latest version',
      'versionRelease': 'View release',
      'versionLinkedNote': 'This copy is linked from a local folder. Update its git checkout to pick up a new release.',
    }

    var zh = {
      'section.label': '技能',
      'section.eyebrow': '智能体技能',
      'section.subtitle': '安装、添加、编辑并校验智能体可加载的技能。',

      'stats.installed': '已安装',
      'stats.available': '可安装',
      'stats.conflicts': '冲突',

      'action.add': '添加技能',
      'action.refresh': '刷新',
      'action.retry': '重试',
      'action.cancel': '取消',
      'action.save': '保存',
      'action.saving': '正在保存…',
      'action.edit': '编辑',
      'action.reload': '从磁盘重新加载',
      'action.delete': '删除',
      'action.deleting': '正在删除…',
      'action.install': '安装',
      'action.installing': '正在安装…',
      'action.update': '更新',
      'action.replace': '替换',
      'action.replacing': '正在替换…',
      'action.installAnyway': '仍然安装',
      'action.dismiss': '关闭',
      'action.clearSearch': '清除搜索',
      'action.view': '查看',
      'action.restore': '恢复',
      'action.restoring': '正在恢复…',
      'action.deleteShadowed': '删除被遮蔽副本',
      'action.applySelected': '安装所选',
      'action.clearSelection': '清除选择',
      'action.saveResource': '保存资源',
      'action.savingResource': '正在保存…',
      'action.deleteResource': '删除资源',
      'action.createResource': '创建',
      'action.closeViewer': '关闭',
      'action.showDiff': '显示变更',
      'action.hideDiff': '隐藏变更',
      'action.selectAll': '全选',
      'action.restoreNow': '替换并恢复',
      'action.updateAll': '全部更新',

      'tab.installed': '已安装',
      'tab.available': '可安装',

      'search.label': '搜索技能',
      'search.placeholder': '搜索名称、描述或使用时机',
      'search.empty': '没有匹配搜索的技能。',
      'search.emptyHint': '试试其他名称，或清除搜索。',

      'loading': '正在加载技能…',
      'refreshing': '正在刷新…',

      'error.title': '无法加载技能',
      'error.load': '技能 API 未返回预期的状态。',
      'error.http': '技能 API 返回了 HTTP {status}。',
      'error.network': '请求未能到达技能 API。',
      'error.saveFailed': '无法保存该技能。',
      'error.deleteFailed': '无法删除该技能。',
      'error.installFailed': '无法安装该技能。',
      'error.loadSkill': '无法从磁盘读取该技能。',
      'error.action': '操作失败。',

      'empty.installed': '在已扫描的根目录中未找到技能。',
      'empty.installedHint': '请添加技能，或从「可安装」页安装一个。',

      'badge.bundle': '目录',
      'badge.flat': '单文件',
      'badge.model': '模型可调用',
      'badge.user': '用户可调用',
      'badge.hidden': '隐藏',
      'badge.rank': 'rank {rank}',
      'badge.conflict': '冲突',
      'badge.invalid': '无效',
      'badge.update': '有更新',
      'badge.installed': '已安装',
      'badge.readonly': '只读',
      'badge.served': '已提供',
      'badge.winner': '生效',
      'badge.shadowed': '被遮蔽',
      'badge.aliased': '别名',
      'badge.resources': '{count} 个资源',
      'badge.resourcesOne': '{count} 个资源',
      'badge.dirty': '未保存',

      'row.noDescription': '暂无描述。',

      'filter.label': '筛选',
      'filter.all': '全部',
      'filter.shadowed': '被遮蔽',
      'filter.served': '已提供',
      'filter.invalid': '无效',
      'filter.writable': '可写',
      'filter.root': '根目录',
      'filter.allRoots': '所有根目录',
      'sort.label': '排序',
      'sort.name': '名称',
      'sort.updated': '最后修改',
      'resolution.hostScopeUnknown': '宿主作用域的目录无法看到会话根目录，因此无法确定是否已提供。',
      'resolution.shadowedHint': '被 {root} 中的 {winner} 遮蔽。',
      'resolution.aliasHint': '{count} 种格式共用同一入口名。',
      'filter.empty': '没有匹配这些筛选条件的技能。',
      'filter.emptyHint': '更改筛选条件或清除搜索。',

      'conflict.title': '技能冲突',
      'conflict.hint': '这些技能会相互遮蔽，智能体可能加载到错误的一个。',
      'conflict.error': '错误',
      'conflict.warning': '警告',
      'conflict.kind.duplicate': '重名',
      'conflict.kind.alias': '别名冲突',
      'conflict.kind.overlap': '描述重叠',
      'conflict.entries': '位于 {roots}',
      'conflict.sharedWords': '共同词：{words}',

      'available.libraries': '技能库',
      'available.librariesHint': '为此插件配置的技能包。',
      'available.plugins': '来自插件',
      'available.pluginsHint': '由已安装插件提供的技能，此处只读。',
      'available.pluginsHostScope': '宿主作用域的注册表无法校验会话目录；本地技能更改会在下一步通过文件系统提供方提供给智能体。',
      'available.emptyTitle': '暂无可安装的技能',
      'available.emptyBody': '在插件的技能库配置中添加一个技能包目录，即可从中安装技能。',
      'available.libraryMissing': '技能库路径不存在：{path}',
      'available.libraryMissingBadge': '缺失',
      'available.libraryEmpty': '此技能库中未找到技能。',
      'available.pluginsEmpty': '插件技能均已在磁盘上。',
      'available.catalogUnavailable': '实时技能目录不可用。',
      'available.installedIn': '位于 {root}',
      'available.confirmUpdate': '这会替换已安装的副本。',
      'available.confirmUpdateResources': '这会替换已安装的副本及其资源。',
      'updateDiff.title': '本次更新的变更',
      'updateDiff.loading': '正在加载更新差异…',
      'updateDiff.error': '无法加载更新差异。',
      'updateDiff.none': 'SKILL.md 没有文本变更；资源文件可能不同。',
      'updateDiff.resourcesOnly': '本次更新会更改资源文件。',
      'updateDiff.summary': '新增 {added} 行，删除 {removed} 行',
      'updateDiff.truncated': '变更过大，无法逐行显示。',
      'updateDiff.added': '新增',
      'updateDiff.removed': '删除',
      'updateDiff.unchanged': '未变',
      'updateDiff.resources': '资源变更',
      'updateDiff.formatChange': '格式变更：{from} → {to}',
      'available.filter.label': '显示',
      'available.filter.all': '全部',
      'available.filter.updates': '有更新',
      'available.filter.installable': '可安装',
      'available.filter.invalid': '无效',
      'available.filter.library': '技能库',
      'available.filter.allLibraries': '所有技能库',
      'available.invalidHint': '此条目的 frontmatter 无效，无法安装。',
      'available.invalidErrors': '{count} 个校验错误',
      'available.selectRow': '选择 {name} 以便安装',
      'available.selectAll': '选择 {library} 中所有可安装条目',
      'available.bulkSummary': '已安装 {ok}/{count}；{failed} 个失败。',
      'available.bulkDone': '已安装 {ok}/{count}。',
      'available.bulkNone': '请至少选择一个条目。',
      'available.bulkFailed': '{count} 个失败。',
      'available.bulkResults': '安装结果',
      'available.bulkHint': '选择可安装条目以一起安装。',
      'available.resourcesSummary': '{count} 个资源',
      'available.resourceSize': '{size}',
      'available.invalidBadge': '无效',
      'available.installConflict': '只读根目录中已存在同名技能，安装后的副本会被遮蔽。',
      'available.count': '{count} 个技能',
      'available.countOne': '{count} 个技能',
      'catalog.provider': '来自 {provider}',

      'editor.newTitle': '添加技能',
      'editor.editTitle': '编辑技能',
      'editor.newSubtitle': '将把 SKILL.md 写入可写的根目录。',
      'editor.editSubtitle': '原子写入；不会静默覆盖外部修改。',
      'editor.loading': '正在读取该技能…',
      'editor.errorsTitle': '错误',
      'editor.conflictsTitle': '阻断性冲突',
      'editor.warningsTitle': '警告',
      'editor.forceOnly': '只有重名或别名冲突可以选择强制保存。',
      'editor.noWritableRoots': '未配置可写的技能根目录，因此无法在此创建技能。',
      'editor.fixErrors': '请先修复下方错误再保存。',
      'editor.checking': '正在检查…',
      'editor.valid': '校验通过。',
      'editor.invalid': '暂时无法保存。',
      'viewer.title': '技能详情',
      'viewer.reading': '正在读取该技能…',
      'viewer.loadError': '无法从磁盘读取该技能。',
      'viewer.error.http': '技能 API 返回了 HTTP {status}。',
      'viewer.whenToUse': '使用时机',
      'viewer.instructions': '指令',
      'viewer.metadata': '详情',
      'viewer.path': '路径',
      'viewer.size': '大小',
      'viewer.updated': '更新时间',
      'viewer.sha': 'SHA-256',
      'viewer.resources': '资源',
      'viewer.noBody': '没有指令正文。',
      'viewer.invalidNotice': '此技能存在校验错误；智能体可能无法加载它。',
      'viewer.readonlyNote': '只读视图。可写根目录中的技能可以编辑。',
      'resources.title': '目录资源',
      'resources.hint': 'references、scripts 和 assets 下的文本文件。',
      'resources.empty': '此目录还没有可编辑的资源文件。',
      'resources.select': '选择一个资源进行编辑。',
      'resources.newPath': '新资源路径',
      'resources.newPathPlaceholder': 'references/example.md',
      'resources.contents': '{file} 的内容',
      'resources.dirty': '未保存',
      'resources.dirtyHint': '保存时使用已加载的 SHA-256，因此不会覆盖外部修改。',
      'resources.saved': '已保存 {file}。',
      'resources.deleted': '已删除 {file}。',
      'resources.loadError': '无法读取该资源。',
      'resources.saveError': '无法保存该资源。',
      'resources.deleteError': '无法删除该资源。',
      'resources.deleteConfirm': '从此目录中删除 {file}？',
      'resources.tooLarge': '此文件过大，无法在此编辑。',
      'resources.binary': '此文件不是文本资源。',
      'resources.loading': '正在读取 {file}…',
      'bundle.show': '目录内容',
      'bundle.summary': '{count} 个文件 · {size}',
      'bundle.skipped': '已跳过：{symlinks} 个符号链接、{hidden} 个隐藏文件、{special} 个特殊文件。',
      'bundle.truncated': '文件列表已截断，部分文件未显示。',
      'bundle.trust': '仅安装普通文件；符号链接、隐藏文件和特殊文件会被跳过。',
      'bundle.empty': '没有资源文件。',
      'trash.title': '回收站与历史版本',
      'trash.hint': '删除、更新和替换的副本都保留在此根目录内，可随时恢复。',
      'trash.empty': '回收站还是空的。',
      'trash.restore': '恢复 {name}',
      'trash.confirmTitle': '替换当前副本？',
      'trash.confirmText': '路径 {path} 仍存在技能。恢复将替换它；当前副本会先归档。',
      'trash.reason.delete': '已删除',
      'trash.reason.update': '上一版本',
      'trash.reason.installUpdate': '安装时替换',
      'trash.restored': '已恢复 {name}。',
      'trash.failed': '无法恢复 {name}。',
      'trash.loadAgain': '刷新',
      'trash.show': '显示回收站（{count}）',
      'trash.hide': '隐藏回收站',

      'field.name': '名称',
      'field.nameHint': '小写字母、数字和单个连字符。',
      'field.nameLocked': '现有技能的名称不可更改。',
      'field.description': '描述',
      'field.descriptionHint': '技能的作用，智能体据此决定是否加载。',
      'field.descriptionPlaceholder': '描述这个技能能帮助智能体做什么。',
      'field.whenToUse': '使用时机（可选）',
      'field.whenToUseHint': '应触发此技能的场景或提示。',
      'field.whenToUsePlaceholder': '当……时使用',
      'field.body': '指令正文（Markdown）',
      'field.bodyHint': '指令正文；留空则只写入 frontmatter。',
      'field.bodyPlaceholder': '在这里编写技能指令。',
      'field.root': '根目录',
      'field.kind': '格式',
      'field.kindHint': '目录（bundle）可以携带资源；单文件（flat）只是一个 Markdown 文件。',
      'field.kindBundle': '目录（bundle）',
      'field.kindFlat': '单文件（flat）',
      'field.invocation': '调用方式',
      'field.modelInvocable': '允许模型调用此技能',
      'field.userInvocable': '允许用户调用此技能',
      'field.force': '即使其他技能同名也保存',
      'field.forceHint': '其他副本仍保留在磁盘上；rank 更低者生效。',
      'field.counter': '{current} / {max}',

      'status.saved': '已保存 · 智能体现在可以看到它。',
      'status.savedNotVisible': '已保存，但智能体目录尚未显示它；可能需要一点时间。',
      'status.savedNoRegistry': '已保存 · 宿主无法从这里观察会话技能目录。文件系统提供方会监听该根目录，智能体将在下一步获取到它。',
      'status.savedWithConflicts': '已保存，但同名副本仍保留在磁盘上；只有 rank 最低者生效。',
      'status.installedWithConflicts': '已安装“{name}”，但同名副本仍保留在磁盘上；只有 rank 最低者生效。',
      'status.refreshed': '已刷新。',
      'status.deleted': '已删除“{name}”。',
      'status.installed': '已安装“{name}”。',
      'status.updated': '已更新“{name}”。',

      'delete.confirm': '删除“{name}”？这会移除相关文件。',

      'aria.section': '技能',
      'aria.summary': '技能概览',
      'aria.views': '技能视图',
      'aria.add': '添加新技能',
      'aria.refresh': '刷新技能',
      'aria.edit': '编辑 {name}',
      'aria.delete': '删除 {name}',
      'aria.view': '查看 {name}',
      'aria.deleteShadowed': '删除 {name} 的被遮蔽副本',
      'aria.install': '安装 {name}',
      'aria.update': '更新 {name}',
      'aria.installAnyway': '仍然安装 {name}',
      'aria.dismiss': '关闭消息',
      'aria.library': '技能库 {label}',
      'aria.deleteConfirmActions': '{name} 的删除确认',
      'aria.confirmDelete': '确认删除 {name}',
      'aria.updateConfirmActions': '{name} 的更新确认',

      'summary': '管理已安装技能、技能库与版本状态。',
      'versionTitle': '版本信息',
      'versionRailTitle': '最新发布',
      'versionCheck': '重新检查',
      'versionChecking': '正在检查…',
      'versionUpToDate': '已是最新版本',
      'versionAvailable': '有新版本：{version}',
      'versionAhead': '领先于 npm 版本',
      'versionAheadDetail': '本地副本（{current}）比最新发布版本（{latest}）更新。',
      'versionUnpublished': '尚未发布到 npm',
      'versionUnpublishedDetail': '没有可与此构建比较的发布版本。',
      'versionUnreachable': '无法检查更新',
      'versionUnreachableDetail': '无法连接 npm registry，请稍后重试。',
      'versionUnknown': '无法比较版本',
      'versionUnknownDetail': '已安装 {current}，最新 {latest}。',
      'versionLastChecked': '上次检查于 {time}',
      'versionCurrent': '当前版本',
      'versionLatest': '最新版本',
      'versionRelease': '查看发布',
      'versionLinkedNote': '此副本从本地文件夹链接。请更新其 git 检出以获取新版本。',
    }

    // -----------------------------------------------------------------------
    // Small pure helpers
    // -----------------------------------------------------------------------
    function hasOwn(obj, key) {
      return Object.prototype.hasOwnProperty.call(obj, key)
    }

    function merged(base, extra) {
      for (var key in extra) if (hasOwn(extra, key)) base[key] = extra[key]
      return base
    }

    function isArray(value) {
      return Object.prototype.toString.call(value) === '[object Array]'
    }

    function arr(value) {
      return isArray(value) ? value : []
    }

    function str(value) {
      return typeof value === 'string' ? value : ''
    }

    function interpolate(text, params) {
      if (!params) return text
      return text.replace(/\{([a-zA-Z0-9_]+)\}/g, function (match, key) {
        return hasOwn(params, key) ? String(params[key]) : match
      })
    }

    /** Local fallback translator: en dictionary, host-locale aware when present. */
    function fallbackTranslate(key, params) {
      var base = hasOwn(en, key) ? en[key] : key
      return params === undefined ? base : interpolate(base, params)
    }

    /** Build the render-time translator: prefer the slot seat, then the live face. */
    function tOf(props, translate) {
      var seat = props && typeof props.t === 'function' ? props.t : null
      if (seat === null) return translate || fallbackTranslate
      return function (key, params) {
        var text
        try {
          text = params === undefined ? seat(key) : seat(key, params)
        } catch (error) {
          text = key
        }
        if (typeof text !== 'string' || text === key) {
          return (translate || fallbackTranslate)(key, params)
        }
        return text
      }
    }

    function envelopeMessage(body) {
      if (!body || typeof body !== 'object') return ''
      if (body.error && typeof body.error.message === 'string' && body.error.message) return body.error.message
      if (typeof body.message === 'string' && body.message) return body.message
      var errors = arr(body.errors)
      for (var i = 0; i < errors.length; i++) {
        if (errors[i] && typeof errors[i].message === 'string' && errors[i].message) return errors[i].message
      }
      return ''
    }

    /** Friendly network error text; keeps a short technical detail when present. */
    function networkMessage(error, tr) {
      var base = tr('error.network')
      var detail = error && typeof error.message === 'string' ? error.message : ''
      if (detail && detail !== 'fetch unavailable') return base + ' ' + detail
      return base
    }

    function readJsonResponse(response) {
      return response.text().then(function (text) {
        var body = null
        if (text) {
          try {
            body = JSON.parse(text)
          } catch (error) {
            body = null
          }
        }
        return { ok: response.ok === true, status: typeof response.status === 'number' ? response.status : 0, body: body }
      })
    }

    function fetchJson(url, options) {
      if (typeof fetch !== 'function') return Promise.reject(new Error('fetch unavailable'))
      var opts = options || {}
      opts.credentials = 'same-origin'
      return fetch(url, opts).then(readJsonResponse)
    }

    function postJson(path, payload) {
      return fetchJson(API_BASE + path, {
        method: 'POST',
        // The host rejects mutations without this marker (CSRF guard); a custom
        // header also forces a preflight on cross-origin attempts.
        headers: { 'content-type': 'application/json', 'x-dsh-skills-studio': '1' },
        body: JSON.stringify(payload || {}),
      })
    }

    function isAbsolutePath(value) {
      if (typeof value !== 'string' || value.length === 0) return false
      if (value.charAt(0) === '/') return true
      if (/^[A-Za-z]:[\\/]/.test(value)) return true
      return false
    }

    function stateUrl(cwd) {
      if (!isAbsolutePath(cwd)) return API_BASE + '/api/state'
      return API_BASE + '/api/state?cwd=' + encodeURIComponent(cwd)
    }

    /** Forward the optional cwd as a query so the JSON body stays exactly per contract. */
    function withCwdPath(path, cwd) {
      if (!isAbsolutePath(cwd)) return path
      return path + (path.indexOf('?') >= 0 ? '&' : '?') + 'cwd=' + encodeURIComponent(cwd)
    }

    function initialOf(value) {
      var text = str(value).trim()
      return text.length > 0 ? text.charAt(0).toUpperCase() : '?'
    }

    function stripFrontmatter(text) {
      if (typeof text !== 'string') return ''
      var normalized = text.replace(/\r\n/g, '\n')
      if (normalized.charCodeAt(0) === 0xfeff) normalized = normalized.slice(1)
      var lines = normalized.split('\n')
      if (lines.length === 0 || lines[0].trim() !== '---') return normalized
      for (var i = 1; i < lines.length; i++) {
        var line = lines[i].trim()
        if (line === '---' || line === '...') return lines.slice(i + 1).join('\n')
      }
      return normalized
    }

    function conflictSeverity(conflict) {
      return conflict && conflict.severity === 'error' ? 'error' : 'warning'
    }

    function blockingConflicts(conflicts) {
      var out = []
      var list = arr(conflicts)
      for (var i = 0; i < list.length; i++) {
        if (list[i] && conflictSeverity(list[i]) === 'error') out.push(list[i])
      }
      return out
    }

    function forceableConflicts(conflicts) {
      var blocking = blockingConflicts(conflicts)
      if (blocking.length === 0) return false
      for (var i = 0; i < blocking.length; i++) {
        var code = blocking[i] && typeof blocking[i].code === 'string' ? blocking[i].code : ''
        if (!FORCEABLE_CONFLICTS[code]) return false
      }
      return true
    }

    function conflictKindKey(code) {
      if (code === 'duplicate-name') return 'conflict.kind.duplicate'
      if (code === 'alias-collision') return 'conflict.kind.alias'
      if (code === 'overlap') return 'conflict.kind.overlap'
      return ''
    }

    function conflictRoots(conflict) {
      var entries = arr(conflict && conflict.entries)
      var labels = []
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i]
        if (!entry || typeof entry !== 'object') continue
        var label = str(entry.rootLabel) || str(entry.rootId)
        if (label && labels.indexOf(label) < 0) labels.push(label)
      }
      return labels
    }

    function writableRoots(data) {
      var roots = arr(data && data.roots)
      var out = []
      for (var i = 0; i < roots.length; i++) {
        if (roots[i] && roots[i].writable === true && typeof roots[i].id === 'string') out.push(roots[i])
      }
      return out
    }

    function rootLabels(data) {
      var labels = {}
      var roots = arr(data && data.roots)
      for (var i = 0; i < roots.length; i++) {
        var root = roots[i]
        if (root && typeof root.id === 'string') labels[root.id] = str(root.label) || root.id
      }
      var skills = arr(data && data.skills)
      for (var j = 0; j < skills.length; j++) {
        var skill = skills[j]
        if (skill && typeof skill.rootId === 'string' && !hasOwn(labels, skill.rootId)) {
          labels[skill.rootId] = str(skill.rootLabel) || skill.rootId
        }
      }
      return labels
    }

    /**
     * Map the host registry probe onto a truthful status line. Three observed
     * states must stay distinct:
     *   checked && visible         -> success (agents can see it now)
     *   checked && !visible        -> warning (catalog has not caught up yet)
     *   !checked (with reason)     -> neutral info, never a failure: the host
     *                                 scope cannot observe the session catalog.
     */
    function registryOutcome(registry, tr) {
      if (!registry || typeof registry !== 'object' || registry.checked !== true) {
        return {
          text: tr('status.savedNoRegistry'),
          tone: 'info',
          detail: str(registry && registry.reason),
        }
      }
      if (registry.visible === true) return { text: tr('status.saved'), tone: 'ok' }
      return { text: tr('status.savedNotVisible'), tone: 'warn' }
    }

    /** True when validation reports the optimistic expected-sha check failed. */
    function hasStaleError(errors) {
      var list = arr(errors)
      for (var i = 0; i < list.length; i += 1) {
        if (list[i] && list[i].code === 'stale') return true
      }
      return false
    }

    /** The first forced conflict message in a success payload, or ''. */
    function forcedConflictMessage(body) {
      var warnings = arr(body && body.warnings)
      for (var i = 0; i < warnings.length; i++) {
        var warning = warnings[i]
        if (warning && warning.severity === 'error') return str(warning.message)
      }
      return ''
    }

    /** Localized item count (the dictionaries only differ for the singular). */
    function countText(tr, count) {
      var key = count === 1 ? 'available.countOne' : 'available.count'
      return tr(key, { count: count })
    }

    function visibleConflicts(data) {
      return arr(data && data.conflicts)
    }

    function availableCount(data) {
      var total = 0
      var libraries = arr(data && data.libraries)
      for (var i = 0; i < libraries.length; i++) {
        var librarySkills = arr(libraries[i] && libraries[i].skills)
        for (var li = 0; li < librarySkills.length; li += 1) {
          if (librarySkills[li] && librarySkills[li].status !== 'invalid') total += 1
        }
      }
      var installed = {}
      var skills = arr(data && data.skills)
      for (var j = 0; j < skills.length; j++) {
        if (skills[j] && skills[j].valid === true && typeof skills[j].name === 'string') installed[skills[j].name] = true
      }
      var catalog = data && data.catalog && typeof data.catalog === 'object' ? data.catalog : null
      // Plugin-provided catalog entries are shown even when the host-scope view
      // cannot cover the local roots; coverage only affects the save probe.
      var entries = arr(catalog && catalog.entries)
      for (var k = 0; k < entries.length; k++) {
        var entry = entries[k]
        if (entry && typeof entry.name === 'string' && !hasOwn(installed, entry.name)) total += 1
      }
      return total
    }

    /** Human-readable byte size for file/resource metadata. */
    function formatSize(bytes) {
      var value = typeof bytes === 'number' && isFinite(bytes) ? bytes : 0
      if (value < 1024) return String(Math.max(0, Math.round(value))) + ' B'
      var units = ['KB', 'MB', 'GB']
      var index = -1
      do {
        value = value / 1024
        index += 1
      } while (value >= 1024 && index < units.length - 1)
      var rounded = value >= 10 ? value.toFixed(0) : value.toFixed(1)
      return rounded + ' ' + units[index]
    }

    /** Index the /api/state resolution block for row-level lookups. */
    function resolutionMaps(resolution) {
      var maps = { served: null, shadowed: {}, winnerOf: {}, duplicateOf: {}, alias: {} }
      if (!resolution || typeof resolution !== 'object') return maps
      if (isArray(resolution.servedIds)) {
        maps.served = {}
        for (var t = 0; t < resolution.servedIds.length; t += 1) {
          if (typeof resolution.servedIds[t] === 'string') maps.served[resolution.servedIds[t]] = true
        }
      }
      var duplicates = arr(resolution.duplicates)
      for (var i = 0; i < duplicates.length; i += 1) {
        var duplicate = duplicates[i]
        if (!duplicate || typeof duplicate !== 'object') continue
        var entries = arr(duplicate.entries)
        for (var j = 0; j < entries.length; j += 1) {
          var entry = entries[j]
          if (!entry || typeof entry.id !== 'string') continue
          if (entry.id === duplicate.winnerId) maps.winnerOf[entry.id] = duplicate
          else maps.shadowed[entry.id] = duplicate
        }
      }
      var groups = arr(resolution.aliasGroups)
      for (var g = 0; g < groups.length; g += 1) {
        var group = groups[g]
        var members = arr(group && group.entries)
        for (var m = 0; m < members.length; m += 1) {
          if (members[m] && typeof members[m].id === 'string') maps.alias[members[m].id] = group
        }
      }
      return maps
    }

    /** Served/shadowed/alias flags for one scanned skill id. */
    function skillResolutionFlags(skill, maps) {
      var id = str(skill && skill.id)
      var servedKnown = maps !== null && maps !== undefined && maps.served !== null && maps.served !== undefined
      return {
        shadowed: !!(id && maps && maps.shadowed && hasOwn(maps.shadowed, id)),
        winner: !!(id && maps && maps.winnerOf && hasOwn(maps.winnerOf, id)),
        aliased: !!(id && maps && maps.alias && hasOwn(maps.alias, id)),
        served: servedKnown ? !!(id && hasOwn(maps.served, id)) : null,
      }
    }

    /** Searchable text for a skill: name, description, when-to-use, and roots. */
    function skillMatchesQuery(skill, query, labels) {
      var q = str(query).trim().toLowerCase()
      if (!q) return true
      if (!skill || typeof skill !== 'object') return false
      var rootLabel = str(skill.rootLabel) || (labels && typeof labels === 'object' ? str(labels[skill.rootId]) : '')
      var haystack = [
        str(skill.name),
        str(skill.description),
        str(skill.whenToUse),
        str(skill.relPath),
        rootLabel,
        str(skill.rootId),
      ].join(' ').toLowerCase()
      return haystack.indexOf(q) >= 0
    }

    /** Apply the Installed-tab filter against resolution maps. */
    function skillMatchesFilter(skill, filter, maps) {
      var name = str(filter) || 'all'
      if (name === 'all') return true
      if (!skill || typeof skill !== 'object') return false
      if (name === 'shadowed') return !!(maps && maps.shadowed && hasOwn(maps.shadowed, str(skill.id)))
      if (name === 'served') return !!(maps && maps.served && hasOwn(maps.served, str(skill.id)))
      if (name === 'invalid') return skill.valid === false
      if (name === 'writable') return skill.writable === true
      return true
    }

    /** Sort a copied skill list for the Installed tab. */
    function sortSkillList(list, sort) {
      var out = arr(list).slice()
      var mode = str(sort) || 'name'
      out.sort(function (a, b) {
        if (mode === 'updated') {
          var at = str(a && a.updatedAt)
          var bt = str(b && b.updatedAt)
          if (at !== bt) return at < bt ? 1 : -1
        }
        var an = str(a && a.name)
        var bn = str(b && b.name)
        if (an !== bn) return an < bn ? -1 : 1
        var ar = str(a && a.relPath)
        var br = str(b && b.relPath)
        return ar < br ? -1 : ar > br ? 1 : 0
      })
      return out
    }

    /**
     * Line diff for the update preview. Returns the full row list (kept,
     * added, removed with old/new line numbers), counts, and a truncation flag.
     * Bounded so a huge rewrite never stalls the page.
     */
    function diffLines(before, after) {
      var left = typeof before === 'string' ? before.replace(/\r\n/g, '\n') : ''
      var right = typeof after === 'string' ? after.replace(/\r\n/g, '\n') : ''
      var a = left.length > 0 ? left.split('\n') : []
      var b = right.length > 0 ? right.split('\n') : []
      if (a.length > 0 && a[a.length - 1] === '') a.pop()
      if (b.length > 0 && b[b.length - 1] === '') b.pop()
      var n = a.length
      var m = b.length
      if (left === right) {
        var same = []
        for (var s = 0; s < n; s += 1) same.push({ kind: 'same', text: a[s], oldNumber: s + 1, newNumber: s + 1 })
        return { lines: same, added: 0, removed: 0, truncated: false, identical: true }
      }
      if (n * m > 250000 || n > 2000 || m > 2000) {
        return { lines: [], added: m, removed: n, truncated: true, identical: false }
      }
      var width = m + 1
      var table = new Int32Array((n + 1) * width)
      var i
      var j
      for (i = n - 1; i >= 0; i -= 1) {
        for (j = m - 1; j >= 0; j -= 1) {
          var cell = i * width + j
          if (a[i] === b[j]) table[cell] = table[(i + 1) * width + j + 1] + 1
          else {
            var down = table[(i + 1) * width + j]
            var across = table[i * width + j + 1]
            table[cell] = down >= across ? down : across
          }
        }
      }
      var lines = []
      var added = 0
      var removed = 0
      i = 0
      j = 0
      while (i < n && j < m) {
        if (a[i] === b[j]) {
          lines.push({ kind: 'same', text: a[i], oldNumber: i + 1, newNumber: j + 1 })
          i += 1
          j += 1
        } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
          lines.push({ kind: 'del', text: a[i], oldNumber: i + 1, newNumber: null })
          removed += 1
          i += 1
        } else {
          lines.push({ kind: 'add', text: b[j], oldNumber: null, newNumber: j + 1 })
          added += 1
          j += 1
        }
      }
      while (i < n) {
        lines.push({ kind: 'del', text: a[i], oldNumber: i + 1, newNumber: null })
        removed += 1
        i += 1
      }
      while (j < m) {
        lines.push({ kind: 'add', text: b[j], oldNumber: null, newNumber: j + 1 })
        added += 1
        j += 1
      }
      return { lines: lines, added: added, removed: removed, truncated: false, identical: false }
    }

    /**
     * Compare two bundle file lists (path + sha256) into added/removed/changed
     * rows for the pre-install and update previews.
     */
    function resourceChanges(beforeFiles, afterFiles) {
      var before = arr(beforeFiles)
      var after = arr(afterFiles)
      var beforeMap = {}
      var afterMap = {}
      var i
      for (i = 0; i < before.length; i += 1) {
        var beforeFile = before[i]
        if (beforeFile && typeof beforeFile.path === 'string') beforeMap[beforeFile.path] = beforeFile
      }
      for (i = 0; i < after.length; i += 1) {
        var afterFile = after[i]
        if (afterFile && typeof afterFile.path === 'string') afterMap[afterFile.path] = afterFile
      }
      var paths = []
      for (var beforePath in beforeMap) if (hasOwn(beforeMap, beforePath)) paths.push(beforePath)
      for (var afterPath in afterMap) {
        if (hasOwn(afterMap, afterPath) && !hasOwn(beforeMap, afterPath)) paths.push(afterPath)
      }
      paths.sort()
      var changes = []
      for (var p = 0; p < paths.length; p += 1) {
        var path = paths[p]
        var oldFile = beforeMap[path]
        var newFile = afterMap[path]
        if (!oldFile) changes.push({ path: path, kind: 'added', size: typeof newFile.size === 'number' ? newFile.size : 0 })
        else if (!newFile) changes.push({ path: path, kind: 'removed', size: typeof oldFile.size === 'number' ? oldFile.size : 0 })
        else if (str(oldFile.sha256) !== str(newFile.sha256) || oldFile.size !== newFile.size) {
          changes.push({ path: path, kind: 'changed', size: typeof newFile.size === 'number' ? newFile.size : 0 })
        }
      }
      return changes
    }

    /** Map a trash manifest reason onto a dictionary key. */
    function trashReasonKey(reason) {
      if (reason === 'delete') return 'trash.reason.delete'
      if (reason === 'update') return 'trash.reason.update'
      if (reason === 'install-update') return 'trash.reason.installUpdate'
      return ''
    }

    /** Count resources or bytes from a bundle metadata block. */
    function bundleStats(bundle) {
      var info = bundle && typeof bundle === 'object' ? bundle : null
      if (!info) return null
      var files = arr(info.files)
      var bytes = typeof info.bytes === 'number' && isFinite(info.bytes) ? info.bytes : 0
      return { count: files.length, bytes: bytes, truncated: info.truncated === true }
    }

    // -----------------------------------------------------------------------
    // Styles — one <style> element, injected once via ctx.effect. Every
    // selector is scoped under `.dsm-root` (plus `@keyframes dsm-spin`), only
    // host theme tokens are used for colour, so light and dark both work.
    // -----------------------------------------------------------------------
    var CSS = [
      '.dsm-root{display:flex;flex-direction:column;gap:16px;width:100%;max-width:720px;margin:0 auto;color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family,inherit);font-size:14px;line-height:22px}',
      '.dsm-root,.dsm-root *,.dsm-root *::before,.dsm-root *::after{box-sizing:border-box}',
      // Zero-specificity resets: :where() keeps the element selectors at (0,1,0)
      // so every class rule below (dsm-btn, dsm-seg-btn, dsm-input, ...) wins the
      // cascade regardless of property or source order.
      '.dsm-root :where(button){margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer}',
      '.dsm-root :where(input,select,textarea){margin:0;color:var(--dsw-alias-label-primary);font:inherit}',
      '.dsm-visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;padding:0;margin:-1px}',
      '.dsm-hero{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px 16px;padding:6px 0 2px}',
      '.dsm-hero-main{display:flex;flex-direction:column;gap:3px;min-width:0}',
      '.dsm-title{margin:0;font-size:20px;line-height:28px;font-weight:600;letter-spacing:-.01em;color:var(--dsw-alias-label-primary)}',
      '.dsm-subtitle{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}',
      '.dsm-hero-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}',
      '.dsm-eyebrow{margin:0;font-size:11px;line-height:16px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary)}',
      '.dsm-note{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}',
      '.dsm-note--warn{color:var(--dsw-alias-state-warn-primary)}',
      '.dsm-note--error{color:var(--dsw-alias-state-error-primary)}',
      '.dsm-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border:1px solid transparent;border-radius:var(--dsw-radius-md);color:var(--dsw-alias-label-primary);font-size:13px;font-weight:500;line-height:20px;white-space:nowrap;transition:background-color .15s ease,color .15s ease,border-color .15s ease,transform .1s ease}',
      '.dsm-btn:active:not(:disabled){transform:scale(.98)}',
      '.dsm-btn:disabled{opacity:.5;cursor:not-allowed}',
      '.dsm-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color);outline-offset:2px}',
      '.dsm-btn--accent{background:var(--dsw-alias-brand-primary-new-colorprimary-new-color);color:var(--dsw-alias-label-primary-inverted)}',
      '.dsm-btn--accent:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-brand-primary-new-colorprimary-new-color) 88%,var(--dsw-alias-label-primary))}',
      '.dsm-btn--ghost{color:var(--dsw-alias-label-secondary)}',
      '.dsm-btn--ghost:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dsm-btn--outline{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}',
      '.dsm-btn--outline:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsm-btn--accent-outline{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary-new-colorprimary-new-color) 40%,var(--dsw-alias-border-l2));color:var(--dsw-alias-brand-primary-new-colorprimary-new-color)}',
      '.dsm-btn--accent-outline:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-brand-primary-new-colorprimary-new-color) 10%,transparent)}',
      '.dsm-btn--danger{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 40%,var(--dsw-alias-border-l2));color:var(--dsw-alias-state-error-primary)}',
      '.dsm-btn--danger:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent)}',
      '.dsm-btn--sm{height:26px;padding:0 9px;border-radius:var(--dsw-radius-sm);font-size:12px;line-height:18px}',
      '.dsm-btn--icon{width:32px;padding:0}',
      '.dsm-spin{animation:dsm-spin .9s linear infinite}',
      '@keyframes dsm-spin{to{transform:rotate(360deg)}}',
      '@media (prefers-reduced-motion:reduce){.dsm-spin{animation:none}.dsm-btn{transition:none}}',
      '.dsm-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}',
      '.dsm-stat{display:flex;flex-direction:column;gap:1px;min-width:0;padding:10px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-2)}',
      '.dsm-stat-value{font-size:20px;line-height:26px;font-weight:600;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}',
      '.dsm-stat-label{font-size:11px;line-height:16px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dsm-stat--alert{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 40%,var(--dsw-alias-border-l2))}',
      '.dsm-stat--alert .dsm-stat-value{color:var(--dsw-alias-state-error-primary)}',
      '.dsm-toolbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}',
      '.dsm-search{position:relative;display:flex;flex:1 1 220px;align-items:center;min-width:0}',
      '.dsm-search-icon{position:absolute;left:10px;display:flex;color:var(--dsw-alias-label-tertiary);pointer-events:none}',
      '.dsm-search .dsm-input{padding:0 34px}',
      '.dsm-input{width:100%;height:34px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;transition:border-color .15s ease}',
      '.dsm-input::placeholder,.dsm-textarea::placeholder{color:var(--dsw-alias-label-tertiary)}',
      '.dsm-input:focus,.dsm-select:focus,.dsm-textarea:focus{outline:2px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color);outline-offset:-1px;border-color:transparent}',
      '.dsm-search-clear{position:absolute;right:5px;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:var(--dsw-radius-sm);color:var(--dsw-alias-label-tertiary)}',
      '.dsm-search-clear:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dsm-seg{display:inline-flex;flex-wrap:wrap;max-width:100%;gap:2px;padding:3px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsm-seg-btn{display:inline-flex;align-items:center;justify-content:center;height:28px;padding:0 14px;border-radius:var(--dsw-radius-sm);color:var(--dsw-alias-label-secondary);font-size:13px;font-weight:500;line-height:20px;transition:background-color .15s ease,color .15s ease}',
      '.dsm-seg-btn:hover{color:var(--dsw-alias-label-primary)}',
      '.dsm-seg-btn[aria-selected="true"],.dsm-seg-btn[aria-checked="true"]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);box-shadow:0 0 0 1px var(--dsw-alias-border-l2)}',
      '.dsm-seg-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color);outline-offset:1px}',
      '.dsm-live{display:flex;align-items:flex-start;gap:8px;padding:9px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}',
      '.dsm-live--ok{border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 35%,var(--dsw-alias-border-l2));color:var(--dsw-alias-label-primary)}',
      '.dsm-live--warn{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 40%,var(--dsw-alias-border-l2));color:var(--dsw-alias-label-primary)}',
      '.dsm-live--error{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 40%,var(--dsw-alias-border-l2));color:var(--dsw-alias-state-error-primary)}',
      '.dsm-live-text{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}',
      '.dsm-live-close{display:inline-flex;flex:none;align-items:center;justify-content:center;width:20px;height:20px;margin:-2px -2px 0 0;border-radius:var(--dsw-radius-xs);color:var(--dsw-alias-label-tertiary)}',
      '.dsm-live-close:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dsm-live-close:focus-visible{outline:2px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color);outline-offset:1px}',
      '.dsm-card{border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-panel);background:var(--dsw-alias-bg-layer-2);overflow:hidden}',
      '.dsm-card--pad{padding:18px}',
      '.dsm-loading{display:flex;align-items:center;gap:10px;padding:26px 18px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-panel);background:var(--dsw-alias-bg-layer-2)}',
      '.dsm-empty{display:flex;flex-direction:column;align-items:center;gap:5px;padding:34px 22px;border:1px dashed var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-panel);background:var(--dsw-alias-bg-layer-2);text-align:center}',
      '.dsm-empty-icon{display:flex;margin-bottom:3px;color:var(--dsw-alias-label-tertiary)}',
      '.dsm-empty-title{margin:0;font-size:14px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dsm-empty-body{margin:0;max-width:430px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}',
      '.dsm-banner{display:flex;flex-direction:column;gap:8px;padding:14px 16px;border-radius:var(--dsw-radius-panel);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2)}',
      '.dsm-banner--error{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,var(--dsw-alias-border-l2));background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 6%,var(--dsw-alias-bg-layer-2))}',
      '.dsm-banner--warn{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 40%,var(--dsw-alias-border-l2));background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 7%,var(--dsw-alias-bg-layer-2))}',
      '.dsm-banner-head{display:flex;align-items:center;gap:8px}',
      '.dsm-banner-title{margin:0;font-size:14px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dsm-banner-hint{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dsm-banner-list{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}',
      '.dsm-banner-item{display:flex;flex-direction:column;gap:2px}',
      '.dsm-banner-item + .dsm-banner-item{padding-top:8px;border-top:1px solid var(--dsw-alias-border-l2)}',
      '.dsm-banner-line{display:flex;flex-wrap:wrap;align-items:center;gap:6px}',
      '.dsm-banner-name{font-size:13px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dsm-banner-msg{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}',
      '.dsm-kind{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:var(--dsw-radius-xs);font-size:10px;line-height:18px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;white-space:nowrap}',
      '.dsm-kind--error{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)}',
      '.dsm-kind--warn{color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 14%,transparent)}',
      '.dsm-section{display:flex;flex-direction:column;gap:10px}',
      '.dsm-section-label{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:0 2px}',
      '.dsm-group{display:flex;flex-direction:column}',
      '.dsm-group-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 16px 9px}',
      '.dsm-group-count{font-size:11px;line-height:16px;font-weight:500;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.dsm-row{border-top:1px solid var(--dsw-alias-border-l2);transition:background-color .15s ease}',
      '.dsm-group-head + .dsm-row,.dsm-group > .dsm-row:first-child,.dsm-lib-body > .dsm-row:first-child{border-top:0}',
      '.dsm-row:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsm-row:focus-within{background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsm-row-main{display:flex;align-items:flex-start;gap:12px;padding:12px 16px}',
      '.dsm-mono{display:inline-flex;flex:none;align-items:center;justify-content:center;width:36px;height:36px;border-radius:var(--dsw-radius-md);background:color-mix(in srgb,var(--dsw-alias-brand-primary-new-colorprimary-new-color) 12%,transparent);color:var(--dsw-alias-brand-primary-new-colorprimary-new-color);font-size:15px;font-weight:600;line-height:1;text-transform:uppercase;user-select:none}',
      '.dsm-row-info{display:flex;flex-direction:column;gap:2px;flex:1 1 auto;min-width:0}',
      '.dsm-row-titleline{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}',
      '.dsm-row-name{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dsm-row-desc{margin:0;overflow:hidden;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dsm-row-badges{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin-top:2px}',
      '.dsm-badge{display:inline-flex;align-items:center;gap:4px;height:18px;padding:0 7px;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:18px;font-weight:500;white-space:nowrap}',
      '.dsm-badge--accent{background:color-mix(in srgb,var(--dsw-alias-brand-primary-new-colorprimary-new-color) 12%,transparent);color:var(--dsw-alias-brand-primary-new-colorprimary-new-color)}',
      '.dsm-badge--success{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);color:var(--dsw-alias-state-success-primary)}',
      '.dsm-badge--warn{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 14%,transparent);color:var(--dsw-alias-state-warn-primary)}',
      '.dsm-badge--error{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary)}',
      '.dsm-badge--muted{border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-tertiary)}',
      '.dsm-row-actions{display:flex;flex:none;align-items:center;gap:4px;margin-left:4px;padding-top:1px}',
      '.dsm-row-error{display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px;margin:0;padding:0 16px 12px;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary)}',
      '.dsm-confirm{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:0 16px 13px 64px}',
      '.dsm-confirm-text{flex:1 1 220px;margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary)}',
      '.dsm-confirm-actions{display:flex;flex-wrap:wrap;gap:6px}',
      '.dsm-lib-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:14px 16px 11px;border-bottom:1px solid var(--dsw-alias-border-l2)}',
      '.dsm-lib-titles{display:flex;flex-direction:column;gap:1px;min-width:0}',
      '.dsm-lib-title{margin:0;font-size:14px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dsm-lib-path{margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.dsm-lib-body{display:flex;flex-direction:column}',
      '.dsm-lib-note{padding:12px 16px}',
      '.dsm-editor{display:flex;flex-direction:column}',
      '.dsm-editor-head{display:flex;flex-direction:column;gap:3px;padding:18px 18px 0}',
      '.dsm-editor-title{margin:0;font-size:16px;line-height:24px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dsm-editor-body{display:flex;flex-direction:column;gap:14px;padding:16px 18px 18px}',
      '.dsm-editor-resources{display:flex;flex-direction:column;gap:10px;padding:16px 18px 18px;border-top:1px solid var(--dsw-alias-border-l2)}',
      '.dsm-field{display:flex;flex-direction:column;gap:5px;min-width:0}',
      '.dsm-label-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px}',
      '.dsm-label{font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.dsm-counter{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.dsm-hint{margin:0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}',
      '.dsm-field-error{margin:0;font-size:11px;line-height:16px;color:var(--dsw-alias-state-error-primary)}',
      '.dsm-textarea{display:block;width:100%;min-height:72px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;resize:vertical}',
      '.dsm-textarea--body{min-height:220px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;line-height:20px}',
      '.dsm-select{width:100%;height:34px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px}',
      '.dsm-row2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}',
      '.dsm-check{display:flex;align-items:flex-start;gap:8px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);cursor:pointer}',
      '.dsm-check:focus-within .dsm-check-text{color:var(--dsw-alias-label-primary)}',
      '.dsm-check input{flex:none;width:15px;height:15px;margin:3px 0 0;accent-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color)}',
      '.dsm-check input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color);outline-offset:2px}',
      '.dsm-check-text{display:flex;flex-direction:column;gap:1px;min-width:0}',
      '.dsm-errors{display:flex;flex-direction:column;gap:4px;padding:10px 12px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 30%,var(--dsw-alias-border-l2));border-radius:var(--dsw-radius-md);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,transparent)}',
      '.dsm-errors--warn{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 35%,var(--dsw-alias-border-l2));background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 8%,transparent)}',
      '.dsm-error-item{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary);overflow-wrap:anywhere}',
      '.dsm-warning-item{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}',
      '.dsm-validation{display:flex;align-items:center;gap:8px;min-height:18px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dsm-validation--ok{color:var(--dsw-alias-state-success-primary)}',
      '.dsm-validation--error{color:var(--dsw-alias-state-error-primary)}',
      '.dsm-editor-actions{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;padding-top:2px}',
      '.dsm-static{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}',
      '.dsm-row--invalid{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 5%,transparent)}',
      '.dsm-row--shadowed .dsm-row-name{color:var(--dsw-alias-label-secondary)}',
      '.dsm-row-errors{display:flex;flex-direction:column;gap:2px;margin-top:2px}',
      '.dsm-row-errors .dsm-field-error{max-width:100%}',
      '.dsm-toolbar-filters{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px}',
      '.dsm-filter{display:flex;flex-direction:column;gap:3px;min-width:0}',
      '.dsm-filter-label{font-size:10px;line-height:14px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary)}',
      '.dsm-select--sm{height:28px;padding:0 6px;font-size:12px;line-height:18px;min-width:110px}',
      '.dsm-toolbar-note{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dsm-viewer{display:flex;flex-direction:column}',
      '.dsm-viewer-head{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:10px;padding:18px 18px 0}',
      '.dsm-viewer-body{display:flex;flex-direction:column;gap:14px;padding:16px 18px 18px}',
      '.dsm-viewer-meta{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px 16px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-layer-2))}',
      '.dsm-meta-cell{display:flex;flex-direction:column;gap:1px;min-width:0}',
      '.dsm-meta-label{font-size:10px;line-height:14px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary)}',
      '.dsm-meta-value{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}',
      '.dsm-viewer-text{display:flex;flex-direction:column;gap:5px;min-width:0}',
      '.dsm-viewer-when{margin:0;padding:9px 12px;border-left:2px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color);background:color-mix(in srgb,var(--dsw-alias-brand-primary-new-colorprimary-new-color) 6%,transparent);border-radius:0 var(--dsw-radius-sm) var(--dsw-radius-sm) 0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}',
      '.dsm-pre{margin:0;padding:12px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-layer-2));font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;line-height:20px;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary);max-height:420px;overflow:auto}',
      '.dsm-resource-list{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}',
      '.dsm-resource-item{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:5px 8px;border-radius:var(--dsw-radius-sm);font-size:12px;line-height:18px}',
      '.dsm-resource-item[data-active="true"]{background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsm-resource-btn{display:flex;flex:1 1 auto;align-items:center;justify-content:space-between;gap:8px;min-width:0;text-align:left;padding:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary)}',
      '.dsm-resource-path{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}',
      '.dsm-resource-size{flex:none;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}',
      '.dsm-diff{border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);overflow:hidden;background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-layer-2))}',
      '.dsm-diff-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l2)}',
      '.dsm-diff-title{margin:0;font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dsm-diff-body{max-height:300px;overflow:auto;padding:6px 0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:18px}',
      '.dsm-diff-line{display:flex;gap:8px;padding:0 12px;white-space:pre-wrap;word-break:break-word}',
      '.dsm-diff-line--add{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);color:var(--dsw-alias-label-primary)}',
      '.dsm-diff-line--del{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-label-primary)}',
      '.dsm-diff-line--same{color:var(--dsw-alias-label-secondary)}',
      '.dsm-diff-num{flex:none;width:34px;text-align:right;color:var(--dsw-alias-label-tertiary);user-select:none}',
      '.dsm-diff-mark{flex:none;width:12px;color:var(--dsw-alias-label-tertiary)}',
      '.dsm-diff-text{flex:1 1 auto;min-width:0}',
      '.dsm-trash-list{display:flex;flex-direction:column;margin:0;padding:0;list-style:none}',
      '.dsm-trash-item{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 16px;border-top:1px solid var(--dsw-alias-border-l2)}',
      '.dsm-trash-item:first-child{border-top:0}',
      '.dsm-trash-info{display:flex;flex:1 1 200px;flex-direction:column;gap:1px;min-width:0}',
      '.dsm-trash-name{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:13px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dsm-trash-meta{margin:0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}',
      '.dsm-summary{display:flex;flex-direction:column;gap:4px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-2)}',
      '.dsm-summary-line{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dsm-bulk-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:10px 16px;border-bottom:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsm-bundle-details{margin-top:4px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}',
      '.dsm-bundle-summary{cursor:pointer;font-weight:500;color:var(--dsw-alias-label-secondary)}',
      '.dsm-bundle-body{display:flex;flex-direction:column;gap:4px;padding-top:6px}',
      '.dsm-bulk-actions{display:flex;flex-wrap:wrap;gap:6px}',
      '.dsm-select-check{display:flex;flex:none;align-items:center;padding:0 0 0 12px}',
      '.dsm-select-check input{width:15px;height:15px;accent-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color)}',
      '.dsm-row--selectable .dsm-row-main{padding-left:4px}',
      '@media (max-width:640px){.dsm-viewer-meta{grid-template-columns:minmax(0,1fr)}.dsm-confirm{padding-left:16px}}',
      '@media (max-width:640px){.dsm-row-main{flex-wrap:wrap}.dsm-row-actions{width:100%;margin-left:48px;padding-top:0}.dsm-confirm{padding-left:16px}.dsm-row2{grid-template-columns:minmax(0,1fr)}.dsm-hero-actions{width:100%}.dsm-hero-actions .dsm-btn--accent{flex:1 1 auto}}',
      '@media (max-width:430px){.dsm-stats{grid-template-columns:minmax(0,1fr)}.dsm-seg{width:100%}.dsm-seg-btn{flex:1 1 0}}',
    ].join('\n')

    function ensureStyles() {
      if (typeof document === 'undefined') return function () {}
      var existing = document.getElementById(STYLE_ID)
      if (existing) return function () {}
      var style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      var parent = document.head || document.documentElement
      if (!parent) return function () {}
      parent.appendChild(style)
      return function () {
        if (style.parentNode) style.parentNode.removeChild(style)
      }
    }

    // -----------------------------------------------------------------------
    // Icons — inline strokes in currentColor, always aria-hidden.
    // -----------------------------------------------------------------------
    function iconProps(size) {
      return {
        viewBox: '0 0 24 24',
        width: size || 16,
        height: size || 16,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      }
    }

    function IconPlus() {
      return h('svg', iconProps(16), h('path', { d: 'M12 5v14' }), h('path', { d: 'M5 12h14' }))
    }

    function IconRefresh() {
      return h(
        'svg',
        iconProps(16),
        h('path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }),
        h('path', { d: 'M21 3v6h-6' }),
      )
    }

    function IconSearch() {
      return h('svg', iconProps(15), h('circle', { cx: 11, cy: 11, r: 7 }), h('path', { d: 'm20 20-3.5-3.5' }))
    }

    function IconEdit() {
      return h(
        'svg',
        iconProps(14),
        h('path', { d: 'M12 20h9' }),
        h('path', { d: 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z' }),
      )
    }

    function IconEye() {
      return h(
        'svg',
        iconProps(14),
        h('path', { d: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-2.5-7Z' }),
        h('circle', { cx: 12, cy: 12, r: 3 }),
      )
    }
    function IconTrash() {
      return h(
        'svg',
        iconProps(14),
        h('path', { d: 'M3 6h18' }),
        h('path', { d: 'M8 6V4h8v2' }),
        h('path', { d: 'M19 6l-1 14H6L5 6' }),
        h('path', { d: 'M10 11v6' }),
        h('path', { d: 'M14 11v6' }),
      )
    }

    function IconAlert() {
      return h(
        'svg',
        iconProps(16),
        h('path', { d: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z' }),
        h('path', { d: 'M12 9v4' }),
        h('path', { d: 'M12 17h.01' }),
      )
    }

    function IconCheck() {
      return h('svg', iconProps(15), h('path', { d: 'M20 6 9 17l-5-5' }))
    }

    function IconX() {
      return h('svg', iconProps(14), h('path', { d: 'M18 6 6 18' }), h('path', { d: 'm6 6 12 12' }))
    }

    function IconBook() {
      return h(
        'svg',
        iconProps(22),
        h('path', { d: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20' }),
        h('path', { d: 'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z' }),
      )
    }

    function IconSpark() {
      return h(
        'svg',
        iconProps(22),
        h('path', { d: 'M12 3v3' }),
        h('path', { d: 'M12 18v3' }),
        h('path', { d: 'M3 12h3' }),
        h('path', { d: 'M18 12h3' }),
        h('path', { d: 'm5.6 5.6 2.1 2.1' }),
        h('path', { d: 'm16.3 16.3 2.1 2.1' }),
        h('path', { d: 'm18.4 5.6-2.1 2.1' }),
        h('path', { d: 'm7.7 16.3-2.1 2.1' }),
      )
    }

    function Spinner() {
      return h(
        'svg',
        { viewBox: '0 0 24 24', width: 15, height: 15, fill: 'none', 'aria-hidden': 'true', focusable: 'false', className: 'dsm-spin' },
        h('circle', { cx: 12, cy: 12, r: 9, stroke: 'currentColor', strokeWidth: 2.5, opacity: '0.25' }),
        h('path', { d: 'M21 12a9 9 0 0 0-9-9', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round' }),
      )
    }

    // -----------------------------------------------------------------------
    // Shared presentational pieces
    // -----------------------------------------------------------------------

    /** A small pill button used for row actions. */
    function PillButton(props) {
      var classes = 'dsm-btn dsm-btn--sm'
      if (props.variant) classes += ' dsm-btn--' + props.variant
      return h(
        'button',
        {
          ref: props.buttonRef,
          type: 'button',
          className: classes,
          onClick: props.onClick,
          disabled: props.disabled === true,
          title: props.title,
          'aria-label': props.ariaLabel,
        },
        props.icon || null,
        props.children,
      )
    }

    /** Rounded monogram tile (decorative: the name is rendered next to it). */
    function Monogram(props) {
      return h('span', { className: 'dsm-mono', 'aria-hidden': 'true' }, initialOf(props.name))
    }

    function Badge(props) {
      var classes = 'dsm-badge' + (props.tone ? ' dsm-badge--' + props.tone : '')
      return h('span', { className: classes, title: props.title }, props.children)
    }

    function KindTag(props) {
      var classes = 'dsm-kind' + (props.tone ? ' dsm-kind--' + props.tone : '')
      return h('span', { className: classes }, props.children)
    }

    function Stats(props) {
      var tr = props.tr
      var data = props.data
      var conflicts = data && data.stats && typeof data.stats.conflicts === 'number' ? data.stats.conflicts : visibleConflicts(data).length
      var installed = data && data.stats && typeof data.stats.skills === 'number' ? data.stats.skills : arr(data && data.skills).length
      var available = availableCount(data)
      var items = [
        { key: 'installed', label: tr('stats.installed'), value: installed },
        { key: 'available', label: tr('stats.available'), value: available },
        { key: 'conflicts', label: tr('stats.conflicts'), value: conflicts, alert: conflicts > 0 },
      ]
      return h(
        'div',
        { className: 'dsm-stats', role: 'group', 'aria-label': tr('aria.summary'), 'data-dsm': 'stats' },
        items.map(function (item) {
          return h(
            'div',
            { key: item.key, className: 'dsm-stat' + (item.alert ? ' dsm-stat--alert' : '') },
            h('span', { className: 'dsm-stat-value' }, String(item.value)),
            h('span', { className: 'dsm-stat-label' }, item.label),
          )
        }),
      )
    }

    function Tabs(props) {
      var tr = props.tr
      var options = [
        { value: 'installed', label: tr('tab.installed') },
        { value: 'available', label: tr('tab.available') },
      ]
      var refs = React.useRef([])
      function onKeyDown(event, index) {
        var dir = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
        if (dir === 0) return
        event.preventDefault()
        var next = (index + dir + options.length) % options.length
        props.onChange(options[next].value)
        var target = refs.current[next]
        if (target && typeof target.focus === 'function') target.focus()
      }
      return h(
        'div',
        { className: 'dsm-seg', role: 'tablist', 'aria-label': tr('aria.views'), 'data-dsm': 'tabs' },
        options.map(function (option, index) {
          var active = props.value === option.value
          return h(
            'button',
            {
              key: option.value,
              ref: function (element) {
                refs.current[index] = element
              },
              type: 'button',
              role: 'tab',
              id: 'dsm-tab-' + option.value,
              'aria-selected': active ? 'true' : 'false',
              'aria-controls': 'dsm-panel-' + option.value,
              tabIndex: active ? 0 : -1,
              className: 'dsm-seg-btn' + (active ? ' is-active' : ''),
              onClick: function () {
                props.onChange(option.value)
              },
              onKeyDown: function (event) {
                onKeyDown(event, index)
              },
            },
            option.label,
          )
        }),
      )
    }

    function ChoiceSeg(props) {
      var options = props.options
      var refs = React.useRef([])
      function onKeyDown(event, index) {
        if (props.disabled === true) return
        var dir = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
        if (dir === 0) return
        event.preventDefault()
        var next = (index + dir + options.length) % options.length
        props.onChange(options[next].value)
        var target = refs.current[next]
        if (target && typeof target.focus === 'function') target.focus()
      }
      return h(
        'div',
        { className: 'dsm-seg', role: 'radiogroup', 'aria-label': props.label },
        options.map(function (option, index) {
          var active = props.value === option.value
          return h(
            'button',
            {
              key: option.value,
              ref: function (element) {
                refs.current[index] = element
              },
              type: 'button',
              role: 'radio',
              'aria-checked': active ? 'true' : 'false',
              tabIndex: active ? 0 : -1,
              disabled: props.disabled === true,
              className: 'dsm-seg-btn' + (active ? ' is-active' : ''),
              onClick: function () {
                if (props.disabled === true) return
                props.onChange(option.value)
              },
              onKeyDown: function (event) {
                onKeyDown(event, index)
              },
            },
            option.label,
          )
        }),
      )
    }

    function LiveMessage(props) {
      var tr = props.tr
      if (!props.message) return null
      var tone = props.message.tone || 'info'
      return h(
        'div',
        {
          className: 'dsm-live' + (tone === 'ok' ? ' dsm-live--ok' : tone === 'warn' ? ' dsm-live--warn' : tone === 'error' ? ' dsm-live--error' : ''),
          role: props.message.role || 'status',
          'aria-live': props.message.role === 'alert' ? 'assertive' : 'polite',
          'data-dsm': 'live',
        },
        h('span', { className: 'dsm-live-text', title: props.message.detail || undefined }, props.message.text),
        h(
          'button',
          {
            type: 'button',
            className: 'dsm-live-close',
            onClick: props.onDismiss,
            'aria-label': tr('aria.dismiss'),
            title: tr('action.dismiss'),
          },
          h(IconX),
        ),
      )
    }

    function ConflictBanner(props) {
      var tr = props.tr
      var list = arr(props.conflicts)
      if (list.length === 0) return null
      var errors = []
      var warnings = []
      for (var i = 0; i < list.length; i++) {
        if (conflictSeverity(list[i]) === 'error') errors.push(list[i])
        else warnings.push(list[i])
      }
      var tone = errors.length > 0 ? 'error' : 'warn'
      return h(
        'div',
        { className: 'dsm-banner ' + (tone === 'error' ? 'dsm-banner--error' : 'dsm-banner--warn'), role: 'alert', 'data-dsm': 'conflict-banner' },
        h(
          'div',
          { className: 'dsm-banner-head' },
          errors.length > 0 ? h(IconAlert) : h(IconSpark),
          h('h3', { className: 'dsm-banner-title' }, tr('conflict.title')),
        ),
        h('p', { className: 'dsm-banner-hint' }, tr('conflict.hint')),
        h(
          'ul',
          { className: 'dsm-banner-list' },
          list.map(function (conflict, index) {
            var severity = conflictSeverity(conflict)
            var kindKey = conflictKindKey(conflict && conflict.code)
            var roots = conflictRoots(conflict)
            var shared = arr(conflict && conflict.sharedWords)
            return h(
              'li',
              { key: (conflict && conflict.code ? conflict.code : 'conflict') + ':' + index, className: 'dsm-banner-item' },
              h(
                'div',
                { className: 'dsm-banner-line' },
                h(KindTag, { tone: severity === 'error' ? 'error' : 'warn' }, severity === 'error' ? tr('conflict.error') : tr('conflict.warning')),
                h('span', { className: 'dsm-banner-name' }, str(conflict && conflict.name) || '—'),
                kindKey ? h('span', { className: 'dsm-badge dsm-badge--muted' }, tr(kindKey)) : null,
              ),
              h('p', { className: 'dsm-banner-msg' }, str(conflict && conflict.message) || ''),
              roots.length > 0 ? h('p', { className: 'dsm-banner-msg' }, tr('conflict.entries', { roots: roots.join(', ') })) : null,
              shared.length > 0 ? h('p', { className: 'dsm-banner-msg' }, tr('conflict.sharedWords', { words: shared.join(', ') })) : null,
            )
          }),
        ),
      )
    }

    function EmptyState(props) {
      return h(
        'div',
        { className: 'dsm-empty', role: 'status' },
        h('span', { className: 'dsm-empty-icon' }, props.icon || h(IconBook)),
        h('p', { className: 'dsm-empty-title' }, props.title),
        props.body ? h('p', { className: 'dsm-empty-body' }, props.body) : null,
      )
    }

    // -----------------------------------------------------------------------
    // Installed tab
    // -----------------------------------------------------------------------

    function groupSkills(data, query, options) {
      var opts = options || {}
      var queryText = str(query).trim().toLowerCase()
      var labels = rootLabels(data)
      var maps = opts.maps && typeof opts.maps === 'object' ? opts.maps : resolutionMaps(data && data.resolution)
      var filter = str(opts.filter) || 'all'
      var rootFilter = str(opts.rootId) || 'all'
      var sort = str(opts.sort) || 'name'
      var skills = arr(data && data.skills)
      var filtered = []
      for (var i = 0; i < skills.length; i++) {
        var skill = skills[i]
        if (!skill || typeof skill !== 'object') continue
        if (!skillMatchesQuery(skill, queryText, labels)) continue
        if (!skillMatchesFilter(skill, filter, maps)) continue
        if (rootFilter !== 'all' && str(skill.rootId) !== rootFilter) continue
        filtered.push(skill)
      }
      var roots = arr(data && data.roots)
      var order = {}
      for (var r = 0; r < roots.length; r++) {
        if (roots[r] && typeof roots[r].id === 'string' && !hasOwn(order, roots[r].id)) order[roots[r].id] = r
      }
      var byRoot = {}
      var rootIds = []
      for (var j = 0; j < filtered.length; j++) {
        var id = typeof filtered[j].rootId === 'string' && filtered[j].rootId ? filtered[j].rootId : 'unknown'
        if (!hasOwn(byRoot, id)) {
          byRoot[id] = []
          rootIds.push(id)
        }
        byRoot[id].push(filtered[j])
      }
      rootIds.sort(function (a, b) {
        var oa = hasOwn(order, a) ? order[a] : 100000
        var ob = hasOwn(order, b) ? order[b] : 100000
        if (oa !== ob) return oa - ob
        return a < b ? -1 : a > b ? 1 : 0
      })
      var groups = []
      for (var k = 0; k < rootIds.length; k++) {
        var rootId = rootIds[k]
        groups.push({ rootId: rootId, label: labels[rootId] || rootId, skills: sortSkillList(byRoot[rootId], sort) })
      }
      return { groups: groups, matchCount: filtered.length, total: skills.length }
    }
    function SkillRow(props) {
      var tr = props.tr
      var skill = props.skill || {}
      var writable = skill.writable === true
      var confirming = props.confirming === true
      var busy = props.busy === true
      var maps = props.resolutionMaps || null
      var flags = skillResolutionFlags(skill, maps)
      var confirmRef = React.useRef(null)
      var triggerRef = React.useRef(null)
      var wasConfirmingRef = React.useRef(false)
      React.useEffect(
        function () {
          if (confirming) {
            wasConfirmingRef.current = true
            if (confirmRef.current && typeof confirmRef.current.focus === 'function') confirmRef.current.focus()
          } else if (wasConfirmingRef.current) {
            wasConfirmingRef.current = false
            if (triggerRef.current && typeof triggerRef.current.focus === 'function') triggerRef.current.focus()
          }
        },
        [confirming],
      )
      var badges = []
      if (skill.kind === 'flat') badges.push({ key: 'kind', text: tr('badge.flat'), tone: 'accent' })
      else if (skill.kind === 'bundle') badges.push({ key: 'kind', text: tr('badge.bundle'), tone: 'accent' })
      if (skill.modelInvocable === true) badges.push({ key: 'model', text: tr('badge.model') })
      if (skill.userInvocable === true) badges.push({ key: 'user', text: tr('badge.user') })
      if (skill.modelInvocable !== true && skill.userInvocable !== true) badges.push({ key: 'hidden', text: tr('badge.hidden'), tone: 'muted' })
      if (typeof skill.rank === 'number') badges.push({ key: 'rank', text: tr('badge.rank', { rank: skill.rank }), tone: 'muted' })
      badges.push({ key: 'root', text: str(skill.rootLabel) || str(skill.rootId) || '—', tone: 'muted' })
      if (flags.shadowed) badges.push({ key: 'shadowed', text: tr('badge.shadowed'), tone: 'warn' })
      if (flags.served === true) badges.push({ key: 'served', text: tr('badge.served'), tone: 'success' })
      else if (flags.winner) badges.push({ key: 'winner', text: tr('badge.winner'), tone: 'accent' })
      if (flags.aliased) badges.push({ key: 'alias', text: tr('badge.aliased'), tone: 'warn' })
      var hasConflict = props.conflict === true
      var skillErrors = arr(skill.errors)
        .filter(function (error) { return error && typeof error.message === 'string' })
        .map(function (error) { return error.message })
      var shadowHint = ''
      if (flags.shadowed && maps && maps.shadowed) {
        var duplicate = maps.shadowed[str(skill.id)]
        var winner = duplicate && duplicate.winner ? duplicate.winner : null
        if (winner) {
          shadowHint = tr('resolution.shadowedHint', {
            winner: str(winner.name) || str(winner.id),
            root: str(winner.rootLabel) || str(winner.rootId),
          })
        }
      }
      var rowClass = 'dsm-row' + (skill.valid === false ? ' dsm-row--invalid' : '') + (flags.shadowed ? ' dsm-row--shadowed' : '')
      var actions = [
        h(PillButton, {
          key: 'view',
          variant: 'ghost',
          icon: h(IconEye),
          onClick: function () {
            props.onView(skill)
          },
          disabled: busy,
          ariaLabel: tr('aria.view', { name: str(skill.name) }),
        }, tr('action.view')),
      ]
      if (writable) {
        actions.push(
          h(PillButton, {
            key: 'edit',
            variant: 'ghost',
            icon: h(IconEdit),
            onClick: function () {
              props.onEdit(skill)
            },
            disabled: busy,
            ariaLabel: tr('aria.edit', { name: str(skill.name) }),
          }, tr('action.edit')),
        )
        if (flags.shadowed) {
          actions.push(
            h(PillButton, {
              key: 'deleteShadowed',
              variant: 'ghost',
              icon: h(IconTrash),
              onClick: function () {
                props.onDeleteStart(skill)
              },
              disabled: busy,
              ariaLabel: tr('aria.deleteShadowed', { name: str(skill.name) }),
            }, tr('action.deleteShadowed')),
          )
        }
        actions.push(
          h(PillButton, {
            key: 'delete',
            buttonRef: triggerRef,
            variant: 'danger',
            icon: h(IconTrash),
            onClick: function () {
              props.onDeleteStart(skill)
            },
            disabled: busy,
            ariaLabel: tr('aria.delete', { name: str(skill.name) }),
          }, tr('action.delete')),
        )
      } else {
        actions.push(h('span', { key: 'readonly', className: 'dsm-badge dsm-badge--muted' }, tr('badge.readonly')))
      }
      return h(
        'div',
        {
          className: rowClass,
          'data-dsm': 'skill-row',
          'data-skill': str(skill.name),
          'data-shadowed': flags.shadowed ? 'true' : 'false',
          'data-served': flags.served === true ? 'true' : flags.served === false ? 'false' : 'unknown',
        },
        h(
          'div',
          { className: 'dsm-row-main' },
          h(Monogram, { name: skill.name }),
          h(
            'div',
            { className: 'dsm-row-info' },
            h(
              'div',
              { className: 'dsm-row-titleline' },
              h('span', { className: 'dsm-row-name', title: str(skill.relPath) }, str(skill.name) || '—'),
              skill.valid === false ? h(KindTag, { tone: 'error' }, tr('badge.invalid')) : null,
              hasConflict ? h(KindTag, { tone: 'error' }, tr('badge.conflict')) : null,
            ),
            h('p', { className: 'dsm-row-desc', title: str(skill.description) }, str(skill.description) || tr('row.noDescription')),
            h(
              'div',
              { className: 'dsm-row-badges' },
              badges.map(function (badge) {
                return h(Badge, { key: badge.key, tone: badge.tone }, badge.text)
              }),
            ),
            skillErrors.length > 0
              ? h(
                  'div',
                  { className: 'dsm-row-errors' },
                  skillErrors.map(function (message, index) {
                    return h('p', { key: index, className: 'dsm-field-error' }, message)
                  }),
                )
              : null,
            shadowHint ? h('p', { className: 'dsm-hint' }, shadowHint) : null,
          ),
          h('div', { className: 'dsm-row-actions' }, actions),
        ),
        confirming
          ? h(
              'div',
              { className: 'dsm-confirm', role: 'group', 'aria-label': tr('aria.deleteConfirmActions', { name: str(skill.name) }) },
              h('p', { className: 'dsm-confirm-text' }, tr('delete.confirm', { name: str(skill.name) })),
              h(
                'div',
                { className: 'dsm-confirm-actions' },
                h(
                  'button',
                  {
                    ref: confirmRef,
                    type: 'button',
                    className: 'dsm-btn dsm-btn--sm dsm-btn--danger',
                    onClick: function () {
                      props.onDeleteConfirm(skill)
                    },
                    disabled: busy,
                    'aria-label': tr('aria.confirmDelete', { name: str(skill.name) }),
                  },
                  busy ? h(Spinner) : null,
                  busy ? tr('action.deleting') : tr('action.delete'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsm-btn dsm-btn--sm dsm-btn--ghost',
                    onClick: function () {
                      props.onDeleteCancel()
                    },
                    disabled: busy,
                  },
                  tr('action.cancel'),
                ),
              ),
            )
          : null,
        props.deleteError && confirming
          ? h('p', { className: 'dsm-row-error', role: 'alert' }, props.deleteError)
          : null,
      )
    }
    function TrashCard(props) {
      var tr = props.tr
      var entries = arr(props.entries)
      var openState = React.useState(false)
      var open = openState[0]
      var setOpen = openState[1]
      var cancelRef = React.useRef(null)
      var confirmId = props.confirmId
      React.useEffect(
        function () {
          if (confirmId && cancelRef.current && typeof cancelRef.current.focus === 'function') cancelRef.current.focus()
        },
        [confirmId],
      )
      if (entries.length === 0) return null
      return h(
        'section',
        { className: 'dsm-card', 'data-dsm': 'trash-card' },
        h(
          'div',
          { className: 'dsm-group-head' },
          h(
            'div',
            { className: 'dsm-lib-titles' },
            h('h3', { className: 'dsm-eyebrow' }, tr('trash.title')),
            open ? h('p', { className: 'dsm-note' }, tr('trash.hint')) : null,
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'dsm-btn dsm-btn--sm dsm-btn--ghost',
              onClick: function () { setOpen(!open) },
              'aria-expanded': open ? 'true' : 'false',
            },
            open ? tr('trash.hide') : tr('trash.show', { count: entries.length }),
          ),
        ),
        open
          ? h(
              'div',
              { className: 'dsm-trash-list' },
              entries.map(function (entry) {
                var key = str(entry && entry.id)
                var reasonKey = trashReasonKey(entry && entry.reason)
                var confirming = confirmId === key
                var busy = props.busyId === key
                var when = str(entry && entry.createdAt)
                var whenText = when ? new Date(when).toLocaleString() : ''
                return h(
                  'div',
                  { key: key, className: 'dsm-trash-item', 'data-dsm': 'trash-item', 'data-trash-id': key },
                  h(
                    'div',
                    { className: 'dsm-trash-info' },
                    h(
                      'span',
                      { className: 'dsm-trash-name' },
                      str(entry && entry.name) || '—',
                      reasonKey ? h(KindTag, { tone: 'warn' }, tr(reasonKey)) : null,
                      entry && entry.kind === 'bundle' ? h(Badge, { tone: 'accent' }, tr('badge.bundle')) : null,
                    ),
                    h(
                      'p',
                      { className: 'dsm-trash-meta' },
                      [str(entry && entry.rootLabel) || str(entry && entry.rootId), str(entry && entry.relPath), whenText].filter(Boolean).join(' · '),
                    ),
                  ),
                  confirming
                    ? h(
                        React.Fragment,
                        null,
                        h(
                          'div',
                          { className: 'dsm-confirm', style: { padding: '0' }, role: 'group', 'aria-label': tr('trash.confirmTitle') },
                          h(
                            'p',
                            { className: 'dsm-confirm-text' },
                            tr('trash.confirmText', { path: str(entry && entry.relPath) }),
                          ),
                          h(
                            'div',
                            { className: 'dsm-confirm-actions' },
                            h(
                              'button',
                              {
                                type: 'button',
                                className: 'dsm-btn dsm-btn--sm dsm-btn--accent',
                                onClick: function () { props.onRestoreConfirm(entry) },
                                disabled: busy || props.anyBusy === true,
                              },
                              busy ? h(Spinner) : null,
                              busy ? tr('action.restoring') : tr('action.restoreNow'),
                            ),
                            h(
                              'button',
                              {
                                ref: cancelRef,
                                type: 'button',
                                className: 'dsm-btn dsm-btn--sm dsm-btn--ghost',
                                onClick: function () { props.onRestoreCancel() },
                                disabled: busy,
                              },
                              tr('action.cancel'),
                            ),
                          ),
                        ),
                      )
                    : h(
                        'button',
                        {
                          type: 'button',
                          className: 'dsm-btn dsm-btn--sm dsm-btn--outline',
                          onClick: function () { props.onRestore(entry) },
                          disabled: busy || props.anyBusy === true,
                          'aria-label': tr('trash.restore', { name: str(entry && entry.name) }),
                        },
                        busy ? h(Spinner) : null,
                        busy ? tr('action.restoring') : tr('action.restore'),
                      ),
                  props.errorId === key && props.error
                    ? h('p', { className: 'dsm-row-error', role: 'alert', style: { padding: '0' } }, props.error)
                    : null,
                )
              }),
            )
          : null,
      )
    }

    function InstalledTab(props) {
      var tr = props.tr
      var data = props.data
      var maps = props.resolutionMaps || resolutionMaps(data && data.resolution)
      var result = groupSkills(data, props.query, { filter: props.filter, rootId: props.rootFilter, sort: props.sort, maps: maps })
      var conflicts = visibleConflicts(data)
      var children = []
      var hasQuery = str(props.query).trim().length > 0
      var filterActive = (str(props.filter) || 'all') !== 'all'
      if (result.total === 0) {
        children.push(h(EmptyState, { key: 'empty', title: tr('empty.installed'), body: tr('empty.installedHint') }))
      } else if (result.matchCount === 0) {
        children.push(
          hasQuery || !filterActive
            ? h(EmptyState, { key: 'empty', title: tr('search.empty'), body: tr('search.emptyHint'), icon: h(IconSearch) })
            : h(EmptyState, { key: 'empty', title: tr('filter.empty'), body: tr('filter.emptyHint'), icon: h(IconSearch) }),
        )
      } else {
        children.push(h(ConflictBanner, { key: 'banner', tr: tr, conflicts: conflicts }))
        var conflictNames = {}
        for (var c = 0; c < conflicts.length; c++) {
          if (conflicts[c] && conflictSeverity(conflicts[c]) === 'error' && typeof conflicts[c].name === 'string') conflictNames[conflicts[c].name] = true
        }
        children.push(
          result.groups.map(function (group) {
            return h(
              'section',
              { key: group.rootId, className: 'dsm-card', 'data-dsm': 'root-group' },
              h(
                'div',
                { className: 'dsm-group-head' },
                h('h3', { className: 'dsm-eyebrow' }, group.label),
                h('span', { className: 'dsm-group-count' }, countText(tr, group.skills.length)),
              ),
              h(
                'div',
                { className: 'dsm-group' },
                group.skills.map(function (skill) {
                  var key = str(skill.id) || (str(skill.rootId) + ':' + str(skill.relPath))
                  return h(SkillRow, {
                    key: key,
                    tr: tr,
                    skill: skill,
                    resolutionMaps: maps,
                    conflict: hasOwn(conflictNames, str(skill.name)),
                    confirming: props.confirmDelete === key,
                    busy: props.busyKey !== null,
                    deleteError: props.rowErrors[key] || '',
                    onView: props.onView,
                    onEdit: props.onEdit,
                    onDeleteStart: props.onDeleteStart,
                    onDeleteCancel: props.onDeleteCancel,
                    onDeleteConfirm: props.onDeleteConfirm,
                  })
                }),
              ),
            )
          }),
        )
      }
      children.push(
        h(TrashCard, {
          key: 'trash',
          tr: tr,
          entries: data && data.trash,
          confirmId: props.trashConfirm,
          busyId: props.trashBusy,
          errorId: props.trashErrorId,
          error: props.trashError,
          anyBusy: props.busyKey !== null,
          onRestore: props.onRestore,
          onRestoreConfirm: props.onRestoreConfirm,
          onRestoreCancel: props.onRestoreCancel,
        }),
      )
      // The tabpanel role must survive loading-independent list states: the
      // Installed|Available tab stays mounted and its aria-controls target has
      // to exist even while the filtered list is empty (for example right after
      // deleting the last matching skill).
      return h(
        'div',
        { className: 'dsm-section', role: 'tabpanel', id: 'dsm-panel-installed', 'aria-labelledby': 'dsm-tab-installed' },
        children,
      )
    }
    // -----------------------------------------------------------------------
    // Read-only skill viewer
    // -----------------------------------------------------------------------

    function SkillViewer(props) {
      var tr = props.tr
      var skill = props.detail || props.skill || {}
      var loading = props.loading === true
      var error = str(props.error)
      var closeRef = React.useRef(null)
      React.useEffect(
        function () {
          if (closeRef.current && typeof closeRef.current.focus === 'function') closeRef.current.focus()
        },
        [],
      )
      var header = h(
        'div',
        { className: 'dsm-viewer-head' },
        h(
          'div',
          { className: 'dsm-hero-main' },
          h('p', { className: 'dsm-eyebrow' }, tr('viewer.title')),
          h('h2', { className: 'dsm-editor-title' }, str(skill.name) || '—'),
          h('p', { className: 'dsm-note' }, str(skill.relPath) || ''),
        ),
        h(
          'button',
          {
            ref: closeRef,
            type: 'button',
            className: 'dsm-btn dsm-btn--sm dsm-btn--ghost',
            onClick: props.onClose,
            'aria-label': tr('action.closeViewer'),
          },
          tr('action.closeViewer'),
        ),
      )
      if (loading) {
        return h(
          'div',
          { className: 'dsm-card dsm-viewer', 'data-dsm': 'skill-viewer', 'aria-busy': 'true' },
          header,
          h('div', { className: 'dsm-loading', role: 'status', style: { border: '0', margin: '12px 18px 18px', padding: '12px 0' } }, h(Spinner), h('span', null, tr('viewer.reading'))),
        )
      }
      if (error) {
        return h(
          'div',
          { className: 'dsm-card dsm-viewer', 'data-dsm': 'skill-viewer', role: 'alert' },
          header,
          h(
            'div',
            { className: 'dsm-viewer-body' },
            h('p', { className: 'dsm-note dsm-note--error' }, error),
            h(
              'div',
              { className: 'dsm-editor-actions' },
              h('button', { type: 'button', className: 'dsm-btn dsm-btn--ghost', onClick: props.onClose }, tr('action.closeViewer')),
              h('button', { type: 'button', className: 'dsm-btn dsm-btn--accent', onClick: props.onRetry }, tr('action.retry')),
            ),
          ),
        )
      }
      var maps = props.resolutionMaps || null
      var flags = skillResolutionFlags(skill, maps)
      var badges = []
      if (skill.kind === 'flat') badges.push({ key: 'kind', text: tr('badge.flat'), tone: 'accent' })
      else if (skill.kind === 'bundle') badges.push({ key: 'kind', text: tr('badge.bundle'), tone: 'accent' })
      if (skill.modelInvocable === true) badges.push({ key: 'model', text: tr('badge.model') })
      if (skill.userInvocable === true) badges.push({ key: 'user', text: tr('badge.user') })
      if (skill.modelInvocable !== true && skill.userInvocable !== true) badges.push({ key: 'hidden', text: tr('badge.hidden'), tone: 'muted' })
      badges.push({ key: 'root', text: str(skill.rootLabel) || str(skill.rootId) || '—', tone: 'muted' })
      if (typeof skill.rank === 'number') badges.push({ key: 'rank', text: tr('badge.rank', { rank: skill.rank }), tone: 'muted' })
      if (flags.shadowed) badges.push({ key: 'shadowed', text: tr('badge.shadowed'), tone: 'warn' })
      if (flags.served === true) badges.push({ key: 'served', text: tr('badge.served'), tone: 'success' })
      else if (flags.winner) badges.push({ key: 'winner', text: tr('badge.winner'), tone: 'accent' })
      if (flags.aliased) badges.push({ key: 'alias', text: tr('badge.aliased'), tone: 'warn' })
      var errors = arr(skill.errors)
        .filter(function (item) { return item && typeof item.message === 'string' })
        .map(function (item) { return item.message })
      var warnings = arr(skill.warnings)
        .filter(function (item) { return item && typeof item.message === 'string' })
        .map(function (item) { return item.message })
      var content = str(skill.content)
      var body = stripFrontmatter(content).replace(/^\n+/, '').trim()
      var bundle = skill.bundle && typeof skill.bundle === 'object' ? skill.bundle : null
      var files = arr(bundle && bundle.files)
      var stats = bundleStats(bundle)
      var updated = str(skill.updatedAt)
      var updatedText = updated ? new Date(updated).toLocaleString() : ''
      var sections = []
      if (skill.valid === false) {
        sections.push(h('p', { key: 'invalid', className: 'dsm-note dsm-note--error' }, tr('viewer.invalidNotice')))
      }
      if (errors.length > 0) {
        sections.push(h(
          'div',
          { key: 'errors', className: 'dsm-errors' },
          h('p', { className: 'dsm-label' }, tr('editor.errorsTitle')),
          errors.map(function (message, index) {
            return h('p', { key: index, className: 'dsm-error-item' }, message)
          }),
        ))
      }
      if (warnings.length > 0) {
        sections.push(h(
          'div',
          { key: 'warnings', className: 'dsm-errors dsm-errors--warn' },
          h('p', { className: 'dsm-label' }, tr('editor.warningsTitle')),
          warnings.map(function (message, index) {
            return h('p', { key: index, className: 'dsm-warning-item' }, message)
          }),
        ))
      }
      if (str(skill.whenToUse).trim() !== '') {
        sections.push(h(
          'div',
          { key: 'when', className: 'dsm-viewer-text' },
          h('h3', { className: 'dsm-eyebrow' }, tr('viewer.whenToUse')),
          h('p', { className: 'dsm-viewer-when' }, str(skill.whenToUse)),
        ))
      }
      sections.push(h(
        'div',
        { key: 'instructions', className: 'dsm-viewer-text' },
        h('h3', { className: 'dsm-eyebrow' }, tr('viewer.instructions')),
        body ? h('pre', { className: 'dsm-pre' }, body) : h('p', { className: 'dsm-note' }, tr('viewer.noBody')),
      ))
      var metaCells = [
        { key: 'path', label: tr('viewer.path'), value: str(skill.path) },
        { key: 'relPath', label: 'relPath', value: str(skill.relPath) },
        { key: 'size', label: tr('viewer.size'), value: typeof skill.size === 'number' ? formatSize(skill.size) : '—' },
        { key: 'updated', label: tr('viewer.updated'), value: updatedText || '—' },
        { key: 'sha', label: tr('viewer.sha'), value: str(skill.sha256) || '—' },
        { key: 'root', label: tr('field.root'), value: (str(skill.rootLabel) || str(skill.rootId) || '—') + ' · ' + str(skill.scope) },
      ]
      sections.push(h(
        'div',
        { key: 'meta', className: 'dsm-viewer-text' },
        h('h3', { className: 'dsm-eyebrow' }, tr('viewer.metadata')),
        h(
          'div',
          { className: 'dsm-viewer-meta' },
          metaCells.map(function (cell) {
            return h(
              'div',
              { key: cell.key, className: 'dsm-meta-cell' },
              h('span', { className: 'dsm-meta-label' }, cell.label),
              h('p', { className: 'dsm-meta-value' }, cell.value),
            )
          }),
        ),
      ))
      if (files.length > 0) {
        sections.push(h(
          'div',
          { key: 'resources', className: 'dsm-viewer-text' },
          h('h3', { className: 'dsm-eyebrow' }, tr('viewer.resources') + (stats ? ' · ' + formatSize(stats.bytes) : '')),
          h(
            'ul',
            { className: 'dsm-resource-list' },
            files.map(function (file) {
              return h(
                'li',
                { key: str(file.path), className: 'dsm-resource-item' },
                h('span', { className: 'dsm-resource-path' }, str(file.path)),
                h('span', { className: 'dsm-resource-size' }, formatSize(file.size)),
              )
            }),
          ),
        ))
      }
      if (skill.writable === true && typeof props.onEdit === 'function') {
        sections.push(h(
          'div',
          { key: 'footer', className: 'dsm-editor-actions' },
          h('button', {
            type: 'button',
            className: 'dsm-btn dsm-btn--accent',
            onClick: function () { props.onEdit(skill) },
          }, tr('action.edit')),
        ))
      }
      return h(
        'div',
        { className: 'dsm-card dsm-viewer', 'data-dsm': 'skill-viewer' },
        header,
        h(
          'div',
          { className: 'dsm-viewer-body' },
          h(
            'div',
            { className: 'dsm-row-badges' },
            badges.map(function (badge) {
              return h(Badge, { key: badge.key, tone: badge.tone }, badge.text)
            }),
          ),
          skill.writable !== true ? h('p', { className: 'dsm-note' }, tr('viewer.readonlyNote')) : null,
          sections,
        ),
      )
    }
    // -----------------------------------------------------------------------
    // Available tab
    // -----------------------------------------------------------------------

    /** Retry options for a row's "Install anyway" button. An update retry must
     * keep its overwrite contract and expected installed sha. */
    function installForceOptions(item) {
      var status = str(item && item.status)
      var installed = item && item.installed && typeof item.installed === 'object' ? item.installed : null
      if (status === 'update' && installed) {
        return { force: true, overwrite: true, expectedSha256: str(installed.sha256) }
      }
      return { force: true }
    }

    function rowMatches(item, query) {
      var q = str(query).trim().toLowerCase()
      if (!q) return true
      var haystack = [
        str(item && item.name),
        str(item && item.description),
        str(item && item.whenToUse),
        str(item && item.relPath),
      ].join(' ').toLowerCase()
      return haystack.indexOf(q) >= 0
    }

    /** Filter one library row by the Available-tab status filter. */
    function libraryItemMatchesFilter(item, filter) {
      var name = str(filter) || 'all'
      if (name === 'all') return true
      var status = str(item && item.status)
      if (name === 'updates') return status === 'update'
      if (name === 'installable') return status === 'available' || status === 'conflict'
      if (name === 'invalid') return status === 'invalid'
      return true
    }

    function UpdateDiff(props) {
      var tr = props.tr
      var item = props.item || {}
      var installed = item.installed && typeof item.installed === 'object' ? item.installed : null
      var state = React.useState({ status: 'loading', error: '', installed: null, library: null })
      var info = state[0]
      var setInfo = state[1]
      var liveRef = React.useRef(true)
      React.useEffect(
        function () {
          liveRef.current = true
          if (!installed) {
            setInfo({ status: 'error', error: tr('updateDiff.error'), installed: null, library: null })
            return function () { liveRef.current = false }
          }
          setInfo({ status: 'loading', error: '', installed: null, library: null })
          var installedUrl = withCwdPath(
            API_BASE +
              '/api/skill?rootId=' +
              encodeURIComponent(str(installed.rootId)) +
              '&relPath=' +
              encodeURIComponent(str(installed.relPath)),
            props.cwd,
          )
          var libraryUrl = withCwdPath(
            API_BASE +
              '/api/library/skill?libraryId=' +
              encodeURIComponent(str(props.libraryId)) +
              '&relPath=' +
              encodeURIComponent(str(item.relPath)),
            props.cwd,
          )
          Promise.all([fetchJson(installedUrl), fetchJson(libraryUrl)])
            .then(function (responses) {
              if (!liveRef.current) return
              var installedResponse = responses[0]
              var libraryResponse = responses[1]
              var installedBody = installedResponse && installedResponse.body
              var libraryBody = libraryResponse && libraryResponse.body
              if (
                installedResponse &&
                installedResponse.ok &&
                installedBody &&
                installedBody.ok === true &&
                installedBody.skill &&
                libraryResponse &&
                libraryResponse.ok &&
                libraryBody &&
                libraryBody.ok === true &&
                libraryBody.entry
              ) {
                setInfo({
                  status: 'ready',
                  error: '',
                  installed: installedBody.skill,
                  library: libraryBody.entry,
                })
                return
              }
              var message = envelopeMessage(libraryBody) || envelopeMessage(installedBody) || tr('updateDiff.error')
              setInfo({ status: 'error', error: message, installed: null, library: null })
            })
            .then(null, function () {
              if (!liveRef.current) return
              setInfo({ status: 'error', error: tr('updateDiff.error'), installed: null, library: null })
            })
          return function () { liveRef.current = false }
        },
        [str(item.relPath), str(item.sha256), str(props.libraryId), str(installed && installed.sha256)],
      )
      if (info.status === 'loading') {
        return h(
          'div',
          { className: 'dsm-diff', 'data-dsm': 'update-diff', role: 'status' },
          h('div', { className: 'dsm-diff-head' }, h('p', { className: 'dsm-diff-title' }, tr('updateDiff.title'))),
          h('div', { className: 'dsm-lib-note' }, h('div', { className: 'dsm-validation' }, h(Spinner), h('span', null, tr('updateDiff.loading')))),
        )
      }
      if (info.status === 'error') {
        return h(
          'div',
          { className: 'dsm-diff', 'data-dsm': 'update-diff' },
          h('div', { className: 'dsm-diff-head' }, h('p', { className: 'dsm-diff-title' }, tr('updateDiff.title'))),
          h('div', { className: 'dsm-lib-note' }, h('p', { className: 'dsm-note dsm-note--warn' }, info.error || tr('updateDiff.error'))),
        )
      }
      var installedSkill = info.installed || {}
      var libraryEntry = info.library || {}
      var diff = diffLines(str(installedSkill.content), str(libraryEntry.content))
      var installedDigest = str(installedSkill.resourcesDigest)
      var libraryDigest = str(libraryEntry.resourcesDigest)
      var resourceChanged = installedDigest !== libraryDigest
      var installedKind = str(installedSkill.kind)
      var libraryKind = str(libraryEntry.kind)
      var formatChanged = installedKind !== '' && libraryKind !== '' && installedKind !== libraryKind
      var changes = resourceChanges(installedSkill.bundle && installedSkill.bundle.files, libraryEntry.bundle && libraryEntry.bundle.files)
      var headChildren = [h('p', { key: 'title', className: 'dsm-diff-title' }, tr('updateDiff.title'))]
      if (!diff.identical) {
        headChildren.push(
          h('span', { key: 'summary', className: 'dsm-note' }, tr('updateDiff.summary', { added: diff.added, removed: diff.removed })),
        )
      }
      if (resourceChanged) {
        headChildren.push(h(Badge, { key: 'resources', tone: 'warn' }, tr('updateDiff.resourcesOnly')))
      }
      if (formatChanged) {
        headChildren.push(
          h(
            Badge,
            { key: 'format', tone: 'warn' },
            tr('updateDiff.formatChange', {
              from: tr(installedKind === 'flat' ? 'badge.flat' : 'badge.bundle'),
              to: tr(libraryKind === 'flat' ? 'badge.flat' : 'badge.bundle'),
            }),
          ),
        )
      }
      var body = []
      if (diff.truncated) {
        body.push(h('div', { key: 'truncated', className: 'dsm-lib-note' }, h('p', { className: 'dsm-note' }, tr('updateDiff.truncated'))))
      } else if (diff.identical) {
        body.push(h('div', { key: 'same', className: 'dsm-lib-note' }, h('p', { className: 'dsm-note' }, tr(resourceChanged ? 'updateDiff.resourcesOnly' : 'updateDiff.none'))))
      } else {
        var rows = diff.lines
        var capped = rows.length > 400
        var shown = capped ? rows.slice(0, 400) : rows
        body.push(
          h(
            'div',
            { key: 'lines', className: 'dsm-diff-body' },
            shown.map(function (line, index) {
              var className = 'dsm-diff-line dsm-diff-line--' + (line.kind === 'add' ? 'add' : line.kind === 'del' ? 'del' : 'same')
              var mark = line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '
              return h(
                'div',
                { key: index, className: className, 'data-diff': line.kind },
                h('span', { className: 'dsm-diff-num' }, String(line.newNumber !== null ? line.newNumber : line.oldNumber !== null ? line.oldNumber : '')),
                h('span', { className: 'dsm-diff-mark' }, mark),
                h('span', { className: 'dsm-diff-text' }, line.text || ' '),
              )
            }),
          ),
        )
        if (capped) {
          body.push(h('div', { key: 'cap', className: 'dsm-lib-note' }, h('p', { className: 'dsm-note' }, tr('updateDiff.truncated'))))
        }
      }
      if (changes.length > 0) {
        body.push(
          h(
            'div',
            { key: 'resource-changes', className: 'dsm-lib-note' },
            h('p', { className: 'dsm-label' }, tr('updateDiff.resources')),
            h(
              'ul',
              { className: 'dsm-resource-list' },
              changes.map(function (change) {
                var mark = change.kind === 'added' ? '+' : change.kind === 'removed' ? '-' : '~'
                return h(
                  'li',
                  { key: change.path, className: 'dsm-resource-item', 'data-diff': change.kind },
                  h('span', { className: 'dsm-diff-mark' }, mark),
                  h('span', { className: 'dsm-resource-path' }, change.path),
                  h('span', { className: 'dsm-resource-size' }, formatSize(change.size)),
                )
              }),
            ),
          ),
        )
      }
      return h(
        'div',
        { className: 'dsm-diff', 'data-dsm': 'update-diff' },
        h('div', { className: 'dsm-diff-head' }, headChildren),
        body,
      )
    }

    function LibraryRow(props) {
      var tr = props.tr
      var item = props.item || {}
      var status = str(item.status)
      var installed = item.installed && typeof item.installed === 'object' ? item.installed : null
      var installedLabel = ''
      if (installed) {
        var label = str(installed.rootLabel) || str(props.rootLabels[installed.rootId]) || ''
        if (label) installedLabel = label
      }
      var busy = props.busy === true
      var disabled = busy || props.anyBusy === true
      var confirming = props.confirming === true
      var invalid = status === 'invalid'
      var selectable = props.selectable === true && !invalid && status !== 'installed'
      var confirmRef = React.useRef(null)
      var triggerRef = React.useRef(null)
      var wasConfirmingRef = React.useRef(false)
      React.useEffect(
        function () {
          if (confirming) {
            wasConfirmingRef.current = true
            if (confirmRef.current && typeof confirmRef.current.focus === 'function') confirmRef.current.focus()
          } else if (wasConfirmingRef.current) {
            wasConfirmingRef.current = false
            if (triggerRef.current && typeof triggerRef.current.focus === 'function') triggerRef.current.focus()
          }
        },
        [confirming],
      )
      var badges = []
      if (item.kind === 'flat') badges.push({ key: 'kind', text: tr('badge.flat'), tone: 'accent' })
      else if (item.kind === 'bundle') badges.push({ key: 'kind', text: tr('badge.bundle'), tone: 'accent' })
      if (installedLabel) badges.push({ key: 'installedIn', text: tr('available.installedIn', { root: installedLabel }) })
      var stats = bundleStats(item.bundle)
      if (stats && stats.count > 0) {
        badges.push({
          key: 'resources',
          text: tr(stats.count === 1 ? 'badge.resourcesOne' : 'badge.resources', { count: stats.count }),
          tone: 'muted',
          title: formatSize(stats.bytes),
        })
      }
      var action = null
      if (status === 'installed') action = h('span', { className: 'dsm-badge dsm-badge--success' }, tr('badge.installed'))
      else if (invalid) action = h('span', { className: 'dsm-badge dsm-badge--error' }, tr('badge.invalid'))
      else if (status === 'update') {
        action = confirming
          ? null
          : h(
              'button',
              {
                ref: triggerRef,
                type: 'button',
                className: 'dsm-btn dsm-btn--sm dsm-btn--accent-outline',
                onClick: function () {
                  props.onUpdateStart(item)
                },
                disabled: disabled,
                'aria-label': tr('aria.update', { name: str(item.name) }),
              },
              h(IconRefresh),
              tr('action.update'),
            )
      } else if (status === 'available') {
        action = h(
          'button',
          {
            type: 'button',
            className: 'dsm-btn dsm-btn--sm dsm-btn--accent-outline',
            onClick: function () {
              props.onInstall(item, {})
            },
            disabled: disabled,
            'aria-label': tr('aria.install', { name: str(item.name) }),
          },
          busy ? h(Spinner) : null,
          busy ? tr('action.installing') : tr('action.install'),
        )
      } else if (status === 'conflict') {
        action = h(
          'button',
          {
            type: 'button',
            className: 'dsm-btn dsm-btn--sm dsm-btn--outline',
            onClick: function () {
              props.onInstall(item, installForceOptions(item))
            },
            disabled: disabled,
            'aria-label': tr('aria.installAnyway', { name: str(item.name) }),
          },
          busy ? h(Spinner) : null,
          tr('action.installAnyway'),
        )
      } else if (status) {
        action = h('span', { className: 'dsm-badge dsm-badge--muted' }, status)
      }
      var rowError = str(props.rowError)
      var canForce = props.force === true
      var errors = arr(item.errors)
        .filter(function (error) { return error && typeof error.message === 'string' })
        .map(function (error) { return error.message })
      var resourceChanged = invalid ? false : arr(item.bundle && item.bundle.files).length > 0
      var confirmText = tr(resourceChanged ? 'available.confirmUpdateResources' : 'available.confirmUpdate')
      var rowClass = 'dsm-row' + (invalid ? ' dsm-row--invalid' : '') + (selectable ? ' dsm-row--selectable' : '')
      return h(
        'div',
        { className: rowClass, 'data-dsm': 'library-row', 'data-skill': str(item.name), 'data-status': status },
        h(
          'div',
          { className: 'dsm-row-main' },
          selectable
            ? h(
                'div',
                { className: 'dsm-select-check' },
                h('input', {
                  type: 'checkbox',
                  checked: props.selected === true,
                  onChange: function () { props.onToggleSelect(item) },
                  disabled: disabled,
                  'aria-label': tr('available.selectRow', { name: str(item.name) }),
                }),
              )
            : null,
          h(Monogram, { name: item.name }),
          h(
            'div',
            { className: 'dsm-row-info' },
            h(
              'div',
              { className: 'dsm-row-titleline' },
              h('span', { className: 'dsm-row-name' }, str(item.name) || '—'),
              invalid ? h(KindTag, { tone: 'error' }, tr('badge.invalid')) : null,
              status === 'installed' ? h(KindTag, null, tr('badge.installed')) : null,
              status === 'update' ? h(KindTag, { tone: 'warn' }, tr('badge.update')) : null,
            ),
            h('p', { className: 'dsm-row-desc', title: str(item.description) }, str(item.description) || tr('row.noDescription')),
            h(
              'div',
              { className: 'dsm-row-badges' },
              badges.map(function (badge) {
                return h(Badge, { key: badge.key, tone: badge.tone, title: badge.title }, badge.text)
              }),
            ),
            status === 'conflict' ? h('p', { className: 'dsm-note dsm-note--warn' }, tr('available.installConflict')) : null,
            item.bundle && typeof item.bundle === 'object'
              ? h(
                  'details',
                  { className: 'dsm-bundle-details', 'data-dsm': 'bundle-details' },
                  h(
                    'summary',
                    { className: 'dsm-bundle-summary' },
                    tr('bundle.show') + ' · ' + tr('bundle.summary', {
                      count: arr(item.bundle.files).length,
                      size: formatSize(item.bundle.bytes),
                    }),
                  ),
                  h(
                    'div',
                    { className: 'dsm-bundle-body' },
                    arr(item.bundle.files).length > 0
                      ? h(
                          'ul',
                          { className: 'dsm-resource-list' },
                          arr(item.bundle.files).map(function (file) {
                            return h(
                              'li',
                              { key: str(file && file.path), className: 'dsm-resource-item' },
                              h('span', { className: 'dsm-resource-path' }, str(file && file.path)),
                              h('span', { className: 'dsm-resource-size' }, formatSize(file && file.size)),
                            )
                          }),
                        )
                      : h('p', { className: 'dsm-note' }, tr('bundle.empty')),
                    h('p', { className: 'dsm-hint' }, tr('bundle.trust')),
                    item.bundle.truncated === true ? h('p', { className: 'dsm-note dsm-note--warn' }, tr('bundle.truncated')) : null,
                    item.bundle.skipped
                      ? h('p', { className: 'dsm-hint' }, tr('bundle.skipped', {
                          symlinks: item.bundle.skipped.symlinks || 0,
                          hidden: item.bundle.skipped.hidden || 0,
                          special: item.bundle.skipped.special || 0,
                        }))
                      : null,
                  ),
                )
              : null,
            invalid
              ? h(
                  'div',
                  { className: 'dsm-row-errors' },
                  errors.length > 0
                    ? errors.map(function (message, index) {
                        return h('p', { key: index, className: 'dsm-field-error' }, message)
                      })
                    : h('p', { className: 'dsm-field-error' }, tr('available.invalidHint')),
                )
              : null,
          ),
          h('div', { className: 'dsm-row-actions' }, action),
        ),
        confirming
          ? h(
              React.Fragment,
              null,
              h(
                'div',
                { className: 'dsm-confirm', role: 'group', 'aria-label': tr('aria.updateConfirmActions', { name: str(item.name) }) },
                h('p', { className: 'dsm-confirm-text' }, confirmText),
                h(
                  'div',
                  { className: 'dsm-confirm-actions' },
                  h(
                    'button',
                    {
                      ref: confirmRef,
                      type: 'button',
                      className: 'dsm-btn dsm-btn--sm dsm-btn--accent',
                      onClick: function () {
                        props.onUpdateConfirm(item)
                      },
                      disabled: disabled,
                    },
                    busy ? h(Spinner) : null,
                    busy ? tr('action.replacing') : tr('action.replace'),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsm-btn dsm-btn--sm dsm-btn--ghost',
                      onClick: function () {
                        props.onUpdateCancel()
                      },
                      disabled: disabled,
                    },
                    tr('action.cancel'),
                  ),
                ),
              ),
              h('div', { style: { padding: '0 16px 13px 64px' } }, h(UpdateDiff, {
                tr: tr,
                item: item,
                libraryId: props.libraryId,
                cwd: props.cwd,
              })),
            )
          : null,
        rowError
          ? h(
              'p',
              { className: 'dsm-row-error', role: 'alert' },
              rowError,
              canForce
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsm-btn dsm-btn--sm dsm-btn--outline',
                      onClick: function () {
                        props.onInstall(item, installForceOptions(item))
                      },
                      disabled: disabled,
                    },
                    tr('action.installAnyway'),
                  )
                : null,
            )
          : null,
      )
    }

    function LibraryCard(props) {
      var tr = props.tr
      var library = props.library || {}
      var skills = arr(library.skills)
      var q = str(props.query).trim()
      var filter = str(props.filter) || 'all'
      var visible = []
      for (var i = 0; i < skills.length; i++) {
        if (rowMatches(skills[i], q) && libraryItemMatchesFilter(skills[i], filter)) visible.push(skills[i])
      }
      if ((q || filter !== 'all') && visible.length === 0) return null
      var selection = props.selection && typeof props.selection === 'object' ? props.selection : {}
      function rowKeyFor(item) {
        return 'install:' + str(library.id) + ':' + (str(item.relPath) || str(item.name))
      }
      var selectable = []
      var selectedItems = []
      for (var s = 0; s < skills.length; s++) {
        var candidate = skills[s]
        var candidateStatus = str(candidate && candidate.status)
        if (candidateStatus === 'installed' || candidateStatus === 'invalid') continue
        selectable.push(candidate)
        if (selection[rowKeyFor(candidate)] === true) selectedItems.push(candidate)
      }
      var allSelected = selectable.length > 0 && selectedItems.length === selectable.length
      var updateItems = []
      for (var u = 0; u < skills.length; u += 1) {
        if (skills[u] && str(skills[u].status) === 'update') updateItems.push(skills[u])
      }
      var missing = library.exists === false
      var label = str(library.label) || str(library.id) || ''
      var bulkResult = props.bulkResult && props.bulkResult.libraryId === str(library.id) ? props.bulkResult : null
      var children = []
      children.push(h(
        'div',
        { key: 'head', className: 'dsm-lib-head' },
        h(
          'div',
          { className: 'dsm-lib-titles' },
          h('h3', { className: 'dsm-lib-title' }, label || '—'),
          h('p', { className: 'dsm-lib-path', title: str(library.path) }, str(library.path) || ''),
        ),
        missing ? h('span', { className: 'dsm-badge dsm-badge--warn' }, tr('available.libraryMissingBadge')) : h('span', { className: 'dsm-badge dsm-badge--muted' }, countText(tr, skills.length)),
      ))
      if (!missing && selectable.length > 0) {
        children.push(h(
          'div',
          { key: 'bulk', className: 'dsm-bulk-bar' },
          h(
            'label',
            { className: 'dsm-check' },
            h('input', {
              type: 'checkbox',
              checked: allSelected,
              onChange: function () { props.onToggleAll(library, !allSelected) },
              disabled: props.bulkBusy === true || props.anyBusy === true,
              'aria-label': tr('available.selectAll', { library: label || str(library.id) }),
            }),
            h('span', { className: 'dsm-check-text' }, h('span', { className: 'dsm-note' }, tr('available.bulkHint'))),
          ),
          h(
            'div',
            { className: 'dsm-bulk-actions' },
            updateItems.length > 0
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsm-btn dsm-btn--sm dsm-btn--accent-outline',
                    onClick: function () { props.onBulkInstall(library, updateItems) },
                    disabled: props.bulkBusy === true || props.anyBusy === true,
                  },
                  tr('action.updateAll') + ' (' + updateItems.length + ')',
                )
              : null,
            selectedItems.length > 0
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsm-btn dsm-btn--sm dsm-btn--ghost',
                    onClick: function () { props.onClearSelection(library) },
                    disabled: props.bulkBusy === true || props.anyBusy === true,
                  },
                  tr('action.clearSelection'),
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'dsm-btn dsm-btn--sm dsm-btn--accent-outline',
                onClick: function () { props.onBulkInstall(library, selectedItems) },
                disabled: selectedItems.length === 0 || props.bulkBusy === true || props.anyBusy === true,
              },
              props.bulkBusy === true ? h(Spinner) : null,
              selectedItems.length > 0
                ? tr('action.applySelected') + ' (' + selectedItems.length + ')'
                : tr('action.applySelected'),
            ),
          ),
        ))
      }
      if (bulkResult) {
        children.push(h(
          'div',
          { key: 'bulk-result', className: 'dsm-lib-note' },
          h(
            'div',
            { className: 'dsm-summary', 'data-dsm': 'bulk-result' },
            h(
              'p',
              { className: 'dsm-label' },
              tr(bulkResult.failed > 0 ? 'available.bulkSummary' : 'available.bulkDone', {
                ok: bulkResult.ok,
                count: bulkResult.results.length,
                failed: bulkResult.failed,
              }),
            ),
            arr(bulkResult.results).map(function (result, index) {
              return h(
                'div',
                { key: index, className: 'dsm-summary-line' },
                h(Badge, { tone: result.ok === true ? 'success' : 'error' }, tr(result.ok === true ? 'badge.installed' : 'badge.invalid')),
                h('span', { className: 'dsm-resource-path' }, str(result.relPath)),
                result.ok === true ? null : h('span', { className: 'dsm-note dsm-note--error' }, str(result.error) || str(result.status)),
              )
            }),
          ),
        ))
      }
      if (missing) {
        children.push(h('div', { key: 'missing', className: 'dsm-lib-note' }, h('p', { className: 'dsm-note' }, tr('available.libraryMissing', { path: str(library.path) }))))
      } else if (visible.length === 0) {
        children.push(h('div', { key: 'empty', className: 'dsm-lib-note' }, h('p', { className: 'dsm-note' }, filter !== 'all' ? tr('filter.empty') : tr('available.libraryEmpty'))))
      } else {
        children.push(h(
          'div',
          { key: 'body', className: 'dsm-lib-body' },
          visible.map(function (item) {
            var key = str(item.relPath) || str(item.name)
            var rowKey = 'install:' + str(library.id) + ':' + key
            return h(LibraryRow, {
              key: key,
              tr: tr,
              item: item,
              libraryId: str(library.id),
              cwd: props.cwd,
              rootLabels: props.rootLabels,
              selectable: true,
              selected: selection[rowKey] === true,
              onToggleSelect: function (target) {
                props.onToggleSelect(library, target)
              },
              busy: props.busyKey === rowKey,
              anyBusy: props.busyKey !== null,
              confirming: props.confirmUpdate === rowKey,
              rowError: props.rowErrors[rowKey] || '',
              force: props.rowForce[rowKey] === true,
              onInstall: function (target, options) {
                props.onInstall(library, target, options)
              },
              onUpdateStart: function (target) {
                props.onUpdateStart(library, target, rowKey)
              },
              onUpdateConfirm: function (target) {
                props.onUpdateConfirm(library, target, rowKey)
              },
              onUpdateCancel: props.onUpdateCancel,
            })
          }),
        ))
      }
      return h(
        'section',
        { className: 'dsm-card', 'aria-label': tr('aria.library', { label: label }), 'data-dsm': 'library-card', 'data-library': str(library.id) },
        children,
      )
    }
    function CatalogGroup(props) {
      var tr = props.tr
      var entries = arr(props.entries)
      var hostScope = props.hostScope === true
      var hostScopeNote = hostScope
        ? h('div', { className: 'dsm-lib-note' }, h('p', { className: 'dsm-note' }, tr('available.pluginsHostScope')))
        : null
      if (hostScope && entries.length === 0) {
        return h(
          'section',
          { className: 'dsm-card', 'data-dsm': 'catalog-group' },
          h(
            'div',
            { className: 'dsm-lib-head' },
            h('div', { className: 'dsm-lib-titles' }, h('h3', { className: 'dsm-lib-title' }, tr('available.plugins')), h('p', { className: 'dsm-lib-path' }, tr('available.pluginsHint'))),
          ),
          hostScopeNote,
        )
      }
      if (entries.length === 0) {
        return h(
          'section',
          { className: 'dsm-card', 'data-dsm': 'catalog-group' },
          h(
            'div',
            { className: 'dsm-lib-head' },
            h('div', { className: 'dsm-lib-titles' }, h('h3', { className: 'dsm-lib-title' }, tr('available.plugins')), h('p', { className: 'dsm-lib-path' }, tr('available.pluginsHint'))),
          ),
          h('div', { className: 'dsm-lib-note' }, h('p', { className: 'dsm-note' }, tr('available.pluginsEmpty'))),
        )
      }
      return h(
        'section',
        { className: 'dsm-card', 'data-dsm': 'catalog-group' },
        h(
          'div',
          { className: 'dsm-lib-head' },
          h('div', { className: 'dsm-lib-titles' }, h('h3', { className: 'dsm-lib-title' }, tr('available.plugins')), h('p', { className: 'dsm-lib-path' }, tr('available.pluginsHint'))),
          h('span', { className: 'dsm-badge dsm-badge--muted' }, countText(tr, entries.length)),
        ),
        h(
          'div',
          { className: 'dsm-lib-body' },
          entries.map(function (entry, index) {
            var provider = str(entry && entry.provider)
            return h(
              'div',
              { key: str(entry && entry.name) || String(index), className: 'dsm-row', 'data-dsm': 'catalog-row' },
              h(
                'div',
                { className: 'dsm-row-main' },
                h(Monogram, { name: entry && entry.name }),
                h(
                  'div',
                  { className: 'dsm-row-info' },
                  h('div', { className: 'dsm-row-titleline' }, h('span', { className: 'dsm-row-name' }, str(entry && entry.name) || '—')),
                  h('p', { className: 'dsm-row-desc', title: str(entry && entry.description) }, str(entry && entry.description) || tr('row.noDescription')),
                  h(
                    'div',
                    { className: 'dsm-row-badges' },
                    provider ? h(Badge, { tone: 'muted' }, tr('catalog.provider', { provider: provider })) : null,
                  ),
                ),
                h('div', { className: 'dsm-row-actions' }, h('span', { className: 'dsm-badge dsm-badge--muted' }, tr('badge.readonly'))),
              ),
            )
          }),
        ),
        hostScopeNote,
      )
    }

    function AvailableTab(props) {
      var tr = props.tr
      var data = props.data
      var query = props.query
      var availFilter = str(props.availFilter) || 'all'
      var filterActive = availFilter !== 'all'
      var libraryFilter = str(props.libraryFilter) || 'all'
      var libraryFilterActive = libraryFilter !== 'all'
      var libraries = arr(data && data.libraries)
      var catalog = data && data.catalog && typeof data.catalog === 'object' ? data.catalog : { available: false, error: null, entries: [] }
      var installed = {}
      var skills = arr(data && data.skills)
      for (var i = 0; i < skills.length; i++) {
        if (skills[i] && skills[i].valid === true && typeof skills[i].name === 'string') installed[skills[i].name] = true
      }
      var catalogCoversLocal = catalog.coversLocalRoots !== false
      var catalogEntries = []
      var entries = arr(catalog.entries)
      for (var j = 0; j < entries.length; j++) {
        var entry = entries[j]
        if (!entry || typeof entry.name !== 'string') continue
        if (hasOwn(installed, entry.name)) continue
        if (!rowMatches(entry, query)) continue
        catalogEntries.push(entry)
      }
      var q = str(query).trim()
      var libraryCards = libraries.filter(function (library) {
        if (libraryFilterActive && str(library && library.id) !== libraryFilter) return false
        var list = arr(library && library.skills)
        if (q) {
          var queryHit = false
          for (var k = 0; k < list.length; k++) if (rowMatches(list[k], q)) { queryHit = true; break }
          if (!queryHit) return false
        }
        if (filterActive) {
          for (var f = 0; f < list.length; f++) if (libraryItemMatchesFilter(list[f], availFilter)) return true
          return false
        }
        return true
      })
      var hasLibraries = libraryCards.length > 0
      var hasCatalog = !filterActive && !libraryFilterActive && catalog.available === true && catalogEntries.length > 0
      var catalogNode = null
      if (!filterActive && !libraryFilterActive) {
        if (catalog.available !== true) {
          catalogNode = h('p', { className: 'dsm-note' }, tr('available.catalogUnavailable'))
        } else if (!q || catalogEntries.length > 0 || entries.length === 0) {
          catalogNode = h(CatalogGroup, { key: 'catalog', tr: tr, entries: catalogEntries, hostScope: !catalogCoversLocal })
        }
      }
      function panel(children) {
        return h(
          'div',
          { className: 'dsm-section', role: 'tabpanel', id: 'dsm-panel-available', 'aria-labelledby': 'dsm-tab-available' },
          children,
        )
      }
      if (!hasLibraries && !hasCatalog) {
        if ((q || filterActive || libraryFilterActive) && (libraries.length > 0 || entries.length > 0)) {
          if (q) return panel(h(EmptyState, { title: tr('search.empty'), body: tr('search.emptyHint'), icon: h(IconSearch) }))
          return panel(h(EmptyState, { title: tr('filter.empty'), body: tr('filter.emptyHint'), icon: h(IconSearch) }))
        }
        if (!filterActive && !libraryFilterActive && catalog.available === true && !catalogCoversLocal) {
          if (catalogNode !== null) return panel(catalogNode)
        }
        return panel(h(
          EmptyState,
          {
            title: tr('available.emptyTitle'),
            body: tr('available.emptyBody') + (catalog.available === false ? ' ' + tr('available.catalogUnavailable') : ''),
            icon: h(IconSpark),
          },
        ))
      }
      var body = []
      if (hasLibraries) {
        body.push(
          h(
            React.Fragment,
            { key: 'libraries' },
            h(
              'div',
              { className: 'dsm-section-label' },
              h('h3', { className: 'dsm-eyebrow' }, tr('available.libraries')),
              h('span', { className: 'dsm-note' }, tr('available.librariesHint')),
            ),
            libraryCards.map(function (library) {
              return h(LibraryCard, {
                key: str(library && library.id),
                tr: tr,
                library: library,
                query: query,
                filter: availFilter,
                cwd: props.cwd,
                selection: props.selection,
                bulkBusy: props.busyKey === 'bulk:' + str(library && library.id),
                bulkResult: props.bulkResult,
                rootLabels: rootLabels(data),
                busyKey: props.busyKey,
                confirmUpdate: props.confirmUpdate,
                rowErrors: props.rowErrors,
                rowForce: props.rowForce,
                onInstall: props.onInstall,
                onUpdateStart: props.onUpdateStart,
                onUpdateConfirm: props.onUpdateConfirm,
                onUpdateCancel: props.onUpdateCancel,
                onToggleSelect: props.onToggleSelect,
                onToggleAll: props.onToggleAll,
                onClearSelection: props.onClearSelection,
                onBulkInstall: props.onBulkInstall,
              })
            }),
          ),
        )
      }
      if (catalogNode !== null) body.push(h('div', { key: 'catalog-slot' }, catalogNode))
      return panel(body)
    }
    // -----------------------------------------------------------------------
    // Add/Edit editor
    // -----------------------------------------------------------------------

    function copyDraft(source) {
      var draft = source && typeof source === 'object' ? source : {}
      return {
        name: str(draft.name),
        description: str(draft.description),
        whenToUse: str(draft.whenToUse),
        modelInvocable: draft.modelInvocable !== false,
        userInvocable: draft.userInvocable !== false,
        kind: draft.kind === 'flat' ? 'flat' : 'bundle',
        rootId: str(draft.rootId),
        body: typeof draft.body === 'string' ? draft.body : '',
      }
    }

    function buildPayload(mode, draft, force, target) {
      var payload = {
        action: mode === 'edit' ? 'update' : 'create',
        rootId: draft.rootId,
        name: str(draft.name).trim(),
        description: str(draft.description).trim(),
        whenToUse: str(draft.whenToUse).trim(),
        modelInvocable: draft.modelInvocable !== false,
        userInvocable: draft.userInvocable !== false,
        body: typeof draft.body === 'string' ? draft.body : '',
        force: force === true,
      }
      if (mode === 'edit') {
        payload.relPath = str(target && target.relPath)
        payload.expectedSha256 = str(target && target.expectedSha256)
      } else {
        payload.kind = draft.kind === 'flat' ? 'flat' : 'bundle'
      }
      return payload
    }

    function ResourcesPanel(props) {
      var tr = props.tr
      var source = props.source || {}
      var target = props.target || {}
      var cwd = props.cwd
      var filesState = React.useState(arr(source.bundle && source.bundle.files))
      var files = filesState[0]
      var setFiles = filesState[1]
      var selectedState = React.useState('')
      var selected = selectedState[0]
      var setSelected = selectedState[1]
      var detailState = React.useState(null)
      var detail = detailState[0]
      var setDetail = detailState[1]
      var statusState = React.useState('idle')
      var status = statusState[0]
      var setStatus = statusState[1]
      var textState = React.useState('')
      var text = textState[0]
      var setText = textState[1]
      var savedTextState = React.useState('')
      var savedText = savedTextState[0]
      var setSavedText = savedTextState[1]
      var errorState = React.useState('')
      var error = errorState[0]
      var setError = errorState[1]
      var noticeState = React.useState('')
      var notice = noticeState[0]
      var setNotice = noticeState[1]
      var busyState = React.useState(false)
      var busy = busyState[0]
      var setBusy = busyState[1]
      var newPathState = React.useState('')
      var newPath = newPathState[0]
      var setNewPath = newPathState[1]
      var confirmState = React.useState(false)
      var confirm = confirmState[0]
      var setConfirm = confirmState[1]
      var seqRef = React.useRef(0)
      var mountedRef = React.useRef(true)
      React.useEffect(function () {
        mountedRef.current = true
        return function () {
          mountedRef.current = false
        }
      }, [])

      function baseParams() {
        return (
          'rootId=' +
          encodeURIComponent(str(target.rootId)) +
          '&relPath=' +
          encodeURIComponent(str(target.relPath))
        )
      }

      function openResource(path) {
        var file = str(path)
        if (!file) return
        seqRef.current += 1
        var seq = seqRef.current
        setSelected(file)
        setStatus('loading')
        setDetail(null)
        setError('')
        setNotice('')
        setConfirm(false)
        var url = withCwdPath(API_BASE + '/api/resource?' + baseParams() + '&file=' + encodeURIComponent(file), cwd)
        fetchJson(url)
          .then(function (response) {
            if (!mountedRef.current || seqRef.current !== seq) return
            var body = response.body
            if (response.ok && body && body.ok === true && body.resource && typeof body.resource === 'object') {
              setDetail(body.resource)
              setText(str(body.resource.content))
              setSavedText(str(body.resource.content))
              setStatus('ready')
              return
            }
            setStatus('error')
            setError(envelopeMessage(body) || tr('resources.loadError'))
          })
          .then(null, function (networkError) {
            if (!mountedRef.current || seqRef.current !== seq) return
            setStatus('error')
            setError(networkMessage(networkError, tr))
          })
      }

      function rememberFile(path, size, sha) {
        setFiles(function (previous) {
          var list = arr(previous).slice()
          var found = false
          for (var i = 0; i < list.length; i += 1) {
            if (str(list[i] && list[i].path) === path) {
              list[i] = { path: path, size: size, sha256: sha }
              found = true
              break
            }
          }
          if (!found) list.push({ path: path, size: size, sha256: sha })
          list.sort(function (a, b) {
            var ap = str(a && a.path)
            var bp = str(b && b.path)
            return ap < bp ? -1 : ap > bp ? 1 : 0
          })
          return list
        })
      }

      function changed() {
        if (typeof props.onChanged === 'function') props.onChanged()
      }

      function saveResource() {
        if (!detail || busy) return
        var file = str(detail.path)
        if (!file) return
        setBusy(true)
        setError('')
        setNotice('')
        var payload = {
          rootId: str(target.rootId),
          relPath: str(target.relPath),
          file: file,
          content: text,
        }
        if (str(detail.sha256)) payload.expectedSha256 = str(detail.sha256)
        postJson(withCwdPath('/api/resource-save', cwd), payload)
          .then(function (response) {
            if (!mountedRef.current) return
            var body = response.body || {}
            if (response.ok && body.ok === true && body.resource) {
              setDetail(body.resource)
              setSavedText(text)
              rememberFile(file, body.resource.size, body.resource.sha256)
              setNotice(tr('resources.saved', { file: file }))
              changed()
              return
            }
            setError(envelopeMessage(body) || tr('resources.saveError'))
          })
          .then(null, function (networkError) {
            if (!mountedRef.current) return
            setError(networkMessage(networkError, tr))
          })
          .then(function () {
            if (mountedRef.current) setBusy(false)
          })
      }

      function deleteResource() {
        if (!detail || busy) return
        var file = str(detail.path)
        if (!file) return
        setBusy(true)
        setError('')
        setNotice('')
        var payload = {
          rootId: str(target.rootId),
          relPath: str(target.relPath),
          file: file,
          expectedSha256: str(detail.sha256),
        }
        postJson(withCwdPath('/api/resource-delete', cwd), payload)
          .then(function (response) {
            if (!mountedRef.current) return
            var body = response.body || {}
            if (response.ok && body.ok === true) {
              setFiles(function (previous) {
                return arr(previous).filter(function (entry) {
                  return str(entry && entry.path) !== file
                })
              })
              setSelected('')
              setDetail(null)
              setStatus('idle')
              setConfirm(false)
              setText('')
              setSavedText('')
              setNotice(tr('resources.deleted', { file: file }))
              changed()
              return
            }
            setError(envelopeMessage(body) || tr('resources.deleteError'))
          })
          .then(null, function (networkError) {
            if (!mountedRef.current) return
            setError(networkMessage(networkError, tr))
          })
          .then(function () {
            if (mountedRef.current) setBusy(false)
          })
      }

      function startCreate() {
        var path = str(newPath).trim()
        if (!path) return
        seqRef.current += 1
        setSelected(path)
        setDetail({ path: path, content: '', sha256: '', size: 0 })
        setText('')
        setSavedText('')
        setStatus('ready')
        setError('')
        setNotice('')
        setConfirm(false)
        setNewPath('')
      }

      var dirty = status === 'ready' && detail !== null && text !== savedText
      var children = []
      children.push(h(
        'div',
        { key: 'head', className: 'dsm-label-row' },
        h('h3', { className: 'dsm-eyebrow' }, tr('resources.title')),
        h('span', { className: 'dsm-note' }, tr('resources.hint')),
      ))
      if (files.length > 0) {
        children.push(h(
          'ul',
          { key: 'files', className: 'dsm-resource-list' },
          files.map(function (file) {
            var path = str(file && file.path)
            return h(
              'li',
              { key: path, className: 'dsm-resource-item', 'data-active': selected === path ? 'true' : 'false' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsm-resource-btn',
                  onClick: function () { openResource(path) },
                  disabled: busy,
                  'aria-label': tr('resources.contents', { file: path }),
                },
                h('span', { className: 'dsm-resource-path' }, path),
                h('span', { className: 'dsm-resource-size' }, formatSize(file && file.size)),
              ),
            )
          }),
        ))
      } else {
        children.push(h('p', { key: 'empty', className: 'dsm-note' }, tr('resources.empty')))
      }
      if (status === 'loading') {
        children.push(h('div', { key: 'loading', className: 'dsm-validation', role: 'status' }, h(Spinner), h('span', null, tr('resources.loading', { file: selected }))))
      } else if (status === 'error') {
        children.push(h(
          'div',
          { key: 'load-error', className: 'dsm-viewer-text' },
          h('p', { className: 'dsm-note dsm-note--error', role: 'alert' }, error || tr('resources.loadError')),
          h(
            'button',
            { type: 'button', className: 'dsm-btn dsm-btn--sm dsm-btn--ghost', onClick: function () { openResource(selected) } },
            tr('action.retry'),
          ),
        ))
      } else if (status === 'ready' && detail !== null) {
        var file = str(detail.path)
        children.push(h(
          'div',
          { key: 'editor', className: 'dsm-field' },
          h(
            'div',
            { className: 'dsm-label-row' },
            h('span', { className: 'dsm-label' }, file),
            dirty ? h('span', { className: 'dsm-badge dsm-badge--warn' }, tr('resources.dirty')) : null,
          ),
          h('textarea', {
            className: 'dsm-textarea dsm-textarea--body',
            rows: 10,
            value: text,
            disabled: busy,
            spellCheck: false,
            'aria-label': tr('resources.contents', { file: file }),
            'data-dsm': 'resource-content',
            onChange: function (event) { setText(event.target.value); setError(''); setNotice('') },
            onKeyDown: function (event) {
              if ((event.metaKey || event.ctrlKey) && event.key === 's') {
                event.preventDefault()
                saveResource()
              }
            },
          }),
          h('p', { className: 'dsm-hint' }, tr('resources.dirtyHint')),
          error ? h('p', { className: 'dsm-note dsm-note--error', role: 'alert' }, error) : null,
          notice ? h('p', { className: 'dsm-note', role: 'status' }, notice) : null,
          confirm
            ? h(
                'div',
                { className: 'dsm-confirm', style: { padding: '0' }, role: 'group', 'aria-label': tr('resources.deleteConfirm', { file: file }) },
                h('p', { className: 'dsm-confirm-text' }, tr('resources.deleteConfirm', { file: file })),
                h(
                  'div',
                  { className: 'dsm-confirm-actions' },
                  h(
                    'button',
                    { type: 'button', className: 'dsm-btn dsm-btn--sm dsm-btn--danger', onClick: deleteResource, disabled: busy },
                    busy ? h(Spinner) : null,
                    tr('action.deleteResource'),
                  ),
                  h(
                    'button',
                    { type: 'button', className: 'dsm-btn dsm-btn--sm dsm-btn--ghost', onClick: function () { setConfirm(false) }, disabled: busy },
                    tr('action.cancel'),
                  ),
                ),
              )
            : h(
                'div',
                { className: 'dsm-editor-actions' },
                str(detail.sha256)
                  ? h(
                      'button',
                      { type: 'button', className: 'dsm-btn dsm-btn--sm dsm-btn--danger', onClick: function () { setConfirm(true) }, disabled: busy },
                      h(IconTrash),
                      tr('action.deleteResource'),
                    )
                  : null,
                h(
                  'button',
                  { type: 'button', className: 'dsm-btn dsm-btn--sm dsm-btn--accent', onClick: saveResource, disabled: busy || !dirty, 'data-dsm': 'resource-save' },
                  busy ? h(Spinner) : null,
                  busy ? tr('action.savingResource') : tr('action.saveResource'),
                ),
              ),
        ))
      } else if (error) {
        children.push(h('p', { key: 'error', className: 'dsm-note dsm-note--error', role: 'alert' }, error))
      } else {
        children.push(h('p', { key: 'select', className: 'dsm-note' }, tr('resources.select')))
      }
      children.push(h(
        'div',
        { key: 'create', className: 'dsm-field' },
        h('label', { className: 'dsm-label', htmlFor: 'dsm-new-resource' }, tr('resources.newPath')),
        h(
          'div',
          { className: 'dsm-row2' },
          h('input', {
            id: 'dsm-new-resource',
            className: 'dsm-input',
            type: 'text',
            value: newPath,
            placeholder: tr('resources.newPathPlaceholder'),
            spellCheck: false,
            disabled: busy,
            onChange: function (event) { setNewPath(event.target.value) },
            onKeyDown: function (event) {
              if (event.key === 'Enter') {
                event.preventDefault()
                startCreate()
              }
            },
          }),
          h(
            'button',
            {
              type: 'button',
              className: 'dsm-btn dsm-btn--outline',
              onClick: startCreate,
              disabled: busy || str(newPath).trim() === '',
            },
            tr('action.createResource'),
          ),
        ),
      ))
      return h(
        'section',
        { className: 'dsm-editor-resources', 'data-dsm': 'resources-panel', 'aria-label': tr('resources.title') },
        children,
      )
    }
    function SkillEditor(props) {
      var tr = props.tr
      var mode = props.mode === 'edit' ? 'edit' : 'create'
      var target = props.target && typeof props.target === 'object' ? props.target : {}
      var roots = arr(props.roots)
      var draftState = React.useState(function () {
        return copyDraft(props.draft)
      })
      var draft = draftState[0]
      var setDraft = draftState[1]
      var validationState = React.useState(null)
      var validation = validationState[0]
      var setValidation = validationState[1]
      var touchedState = React.useState(false)
      var touched = touchedState[0]
      var setTouched = touchedState[1]
      var validatingState = React.useState(false)
      var validating = validatingState[0]
      var setValidating = validatingState[1]
      var validateErrorState = React.useState('')
      var validateError = validateErrorState[0]
      var setValidateError = validateErrorState[1]
      var savingState = React.useState(false)
      var saving = savingState[0]
      var setSaving = savingState[1]
      var saveErrorState = React.useState('')
      var saveError = saveErrorState[0]
      var setSaveError = saveErrorState[1]
      var forceState = React.useState(false)
      var force = forceState[0]
      var setForce = forceState[1]
      var nameRef = React.useRef(null)
      var descRef = React.useRef(null)
      var mountedRef = React.useRef(true)
      var validateSeq = React.useRef(0)
      React.useEffect(function () {
        mountedRef.current = true
        var focusTarget = mode === 'edit' ? descRef.current : nameRef.current
        if (focusTarget && typeof focusTarget.focus === 'function') focusTarget.focus()
        return function () {
          mountedRef.current = false
        }
      }, [])

      React.useEffect(function () {
        if (typeof props.onBusyChange === 'function') props.onBusyChange(saving)
        return function () {
          if (typeof props.onBusyChange === 'function') props.onBusyChange(false)
        }
      }, [saving])

      function update(field, value) {
        setTouched(true)
        setSaveError('')
        setForce(false)
        setDraft(function (previous) {
          var next = merged({}, previous)
          next[field] = value
          return next
        })
      }

      var validateKey = [
        draft.name,
        draft.description,
        draft.whenToUse,
        draft.body,
        draft.modelInvocable,
        draft.userInvocable,
        draft.kind,
        draft.rootId,
      ].join('\u0000')

      React.useEffect(
        function () {
          if (!touched) return undefined
          var seq = ++validateSeq.current
          setValidating(true)
          setValidateError('')
          var payload = buildPayload(mode, draft, false, target)
          var timer = setTimeout(function () {
            postJson(withCwdPath('/api/validate', props.cwd), payload)
              .then(function (response) {
                if (!mountedRef.current || seq !== validateSeq.current) return
                var body = response.body || {}
                var errors = arr(body.errors)
                var conflicts = arr(body.conflicts)
                var warnings = arr(body.warnings)
                if (errors.length > 0 || conflicts.length > 0 || warnings.length > 0 || body.ok === false) {
                  setValidation({ errors: errors, conflicts: conflicts, warnings: warnings })
                } else if (response.ok) {
                  setValidation({ errors: [], conflicts: [], warnings: [] })
                } else {
                  setValidation(null)
                  setValidateError(envelopeMessage(body) || tr('error.http', { status: response.status }))
                }
              })
              .then(null, function (error) {
                if (!mountedRef.current || seq !== validateSeq.current) return
                setValidation(null)
                setValidateError(networkMessage(error, tr))
              })
              .then(function () {
                if (!mountedRef.current || seq !== validateSeq.current) return
                setValidating(false)
              })
          }, VALIDATE_DEBOUNCE_MS)
          return function () {
            clearTimeout(timer)
          }
        },
        [validateKey],
      )

      var errors = validation ? arr(validation.errors) : []
      var stale = hasStaleError(errors)
      var conflicts = validation ? arr(validation.conflicts) : []
      var warnings = validation ? arr(validation.warnings) : []
      var blocking = blockingConflicts(conflicts)
      var forceable = forceableConflicts(conflicts)
      var fieldErrors = {}
      var generalErrors = []
      var knownFields = { name: true, description: true, whenToUse: true, body: true, rootId: true, kind: true }
      for (var i = 0; i < errors.length; i++) {
        var errorItem = errors[i]
        var field = str(errorItem && errorItem.field)
        if (field && hasOwn(knownFields, field)) {
          if (!hasOwn(fieldErrors, field)) fieldErrors[field] = str(errorItem && errorItem.message) || tr('error.action')
        } else {
          generalErrors.push(str(errorItem && errorItem.message) || tr('error.action'))
        }
      }
      var blockingNotForceable = blocking.length > 0 && !forceable
      var blockedByConflicts = blocking.length > 0 && !(force && forceable)
      var invalid = errors.length > 0 || blockedByConflicts
      var filled = str(draft.name).trim().length > 0 && str(draft.description).trim().length > 0
      var canSave = !saving && !invalid && filled
      var writable = roots.length > 0

      function onSave(event) {
        if (event && typeof event.preventDefault === 'function') event.preventDefault()
        if (saving) return
        setTouched(true)
        if (!filled || invalid) {
          setSaveError(errors.length > 0 || blocking.length > 0 ? tr('editor.fixErrors') : '')
          return
        }
        setSaving(true)
        setSaveError('')
        var payload = buildPayload(mode, draft, force && forceable, target)
        postJson(withCwdPath('/api/save', props.cwd), payload)
          .then(function (response) {
            if (!mountedRef.current) return
            var body = response.body || {}
            if (response.ok && body.ok === true) {
              props.onSaved(body)
              return
            }
            var nextErrors = arr(body.errors)
            var nextConflicts = arr(body.conflicts)
            var nextWarnings = arr(body.warnings)
            if (nextErrors.length > 0 || nextConflicts.length > 0 || nextWarnings.length > 0) {
              setValidation({ errors: nextErrors, conflicts: nextConflicts, warnings: nextWarnings })
            }
            setSaveError(envelopeMessage(body) || tr('error.saveFailed'))
            setSaving(false)
          })
          .then(null, function (error) {
            if (!mountedRef.current) return
            setSaveError(networkMessage(error, tr))
            setSaving(false)
          })
      }

      function fieldError(field) {
        return hasOwn(fieldErrors, field) ? fieldErrors[field] : ''
      }

      function fieldShell(labelKey, counter, children, fieldKey) {
        var error = fieldError(fieldKey)
        return h(
          'div',
          { className: 'dsm-field' },
          h(
            'div',
            { className: 'dsm-label-row' },
            h('label', { className: 'dsm-label', htmlFor: 'dsm-f-' + fieldKey }, tr(labelKey)),
            counter ? h('span', { className: 'dsm-counter' }, counter) : null,
          ),
          children,
          error ? h('p', { className: 'dsm-field-error', role: 'alert' }, error) : null,
        )
      }

      var title = mode === 'edit' ? tr('editor.editTitle') : tr('editor.newTitle')
      var subtitle = mode === 'edit' ? tr('editor.editSubtitle') : tr('editor.newSubtitle')
      var rootSelect = null
      if (mode === 'edit') {
        var editRootLabel = ''
        for (var r = 0; r < roots.length; r++) {
          if (roots[r] && roots[r].id === draft.rootId) editRootLabel = str(roots[r].label) || str(roots[r].id)
        }
        rootSelect = h(
          'div',
          { className: 'dsm-field' },
          h('div', { className: 'dsm-label-row' }, h('span', { className: 'dsm-label' }, tr('field.root'))),
          h(
            'div',
            { className: 'dsm-static' },
            h('span', { className: 'dsm-badge dsm-badge--muted' }, editRootLabel || draft.rootId || '—'),
          ),
          fieldError('rootId') ? h('p', { className: 'dsm-field-error', role: 'alert' }, fieldError('rootId')) : null,
        )
      } else {
        rootSelect = fieldShell(
          'field.root',
          '',
          h(
            'select',
            {
              id: 'dsm-f-rootId',
              className: 'dsm-select',
              value: draft.rootId,
              disabled: saving,
              onChange: function (event) {
                update('rootId', event.target.value)
              },
            },
            roots.map(function (root) {
              return h('option', { key: str(root.id), value: str(root.id) }, str(root.label) || str(root.id))
            }),
          ),
          'rootId',
        )
      }

      var kindControl = null
      if (mode === 'edit') {
        kindControl = h(
          'div',
          { className: 'dsm-static' },
          h('span', { className: 'dsm-badge dsm-badge--muted' }, tr('field.kind')),
          h('span', null, draft.kind === 'flat' ? tr('field.kindFlat') : tr('field.kindBundle')),
        )
      } else {
        kindControl = h(
          'div',
          { className: 'dsm-field' },
          h('div', { className: 'dsm-label-row' }, h('span', { className: 'dsm-label' }, tr('field.kind'))),
          h(ChoiceSeg, {
            label: tr('field.kind'),
            value: draft.kind,
            disabled: saving,
            options: [
              { value: 'bundle', label: tr('field.kindBundle') },
              { value: 'flat', label: tr('field.kindFlat') },
            ],
            onChange: function (value) {
              update('kind', value)
            },
          }),
          h('p', { className: 'dsm-hint' }, tr('field.kindHint')),
          fieldError('kind') ? h('p', { className: 'dsm-field-error' }, fieldError('kind')) : null,
        )
      }

      return h(
        'div',
        {
          className: 'dsm-card dsm-editor',
          'data-dsm': 'editor',
          onKeyDown: function (event) {
            if (!event || event.key !== 'Escape') return
            event.preventDefault()
            event.stopPropagation()
            if (saving) return
            props.onCancel()
          },
        },
        h(
          'div',
          { className: 'dsm-editor-head' },
          h('h2', { className: 'dsm-editor-title', id: 'dsm-editor-title' }, title),
          h('p', { className: 'dsm-note' }, subtitle),
        ),
        h(
          'form',
          {
            className: 'dsm-editor-body',
            onSubmit: onSave,
            noValidate: true,
            'aria-labelledby': 'dsm-editor-title',
          },
          fieldShell(
            'field.name',
            tr('field.counter', { current: String(draft.name.length), max: String(NAME_MAX) }),
            h('input', {
              id: 'dsm-f-name',
              ref: nameRef,
              className: 'dsm-input',
              type: 'text',
              value: draft.name,
              maxLength: NAME_MAX,
              disabled: mode === 'edit' || saving,
              autoComplete: 'off',
              spellCheck: false,
              'aria-invalid': fieldError('name') ? 'true' : 'false',
              onChange: function (event) {
                update('name', event.target.value)
              },
            }),
            'name',
          ),
          mode === 'edit' ? h('p', { className: 'dsm-hint' }, tr('field.nameLocked')) : h('p', { className: 'dsm-hint' }, tr('field.nameHint')),
          fieldShell(
            'field.description',
            tr('field.counter', { current: String(draft.description.length), max: String(DESCRIPTION_MAX) }),
            h('textarea', {
              id: 'dsm-f-description',
              ref: descRef,
              className: 'dsm-textarea',
              rows: 3,
              value: draft.description,
              maxLength: DESCRIPTION_MAX,
              disabled: saving,
              placeholder: tr('field.descriptionPlaceholder'),
              'aria-invalid': fieldError('description') ? 'true' : 'false',
              onChange: function (event) {
                update('description', event.target.value)
              },
            }),
            'description',
          ),
          h('p', { className: 'dsm-hint' }, tr('field.descriptionHint')),
          fieldShell(
            'field.whenToUse',
            tr('field.counter', { current: String(draft.whenToUse.length), max: String(WHEN_MAX) }),
            h('textarea', {
              id: 'dsm-f-whenToUse',
              className: 'dsm-textarea',
              rows: 2,
              value: draft.whenToUse,
              maxLength: WHEN_MAX,
              disabled: saving,
              placeholder: tr('field.whenToUsePlaceholder'),
              'aria-invalid': fieldError('whenToUse') ? 'true' : 'false',
              onChange: function (event) {
                update('whenToUse', event.target.value)
              },
            }),
            'whenToUse',
          ),
          h('p', { className: 'dsm-hint' }, tr('field.whenToUseHint')),
          h(
            'div',
            { className: 'dsm-row2' },
            rootSelect,
            kindControl,
          ),
          h(
            'div',
            { className: 'dsm-field', role: 'group', 'aria-labelledby': 'dsm-invocation-label' },
            h('span', { className: 'dsm-label', id: 'dsm-invocation-label' }, tr('field.invocation')),
            h(
              'label',
              { className: 'dsm-check' },
              h('input', {
                type: 'checkbox',
                checked: draft.modelInvocable,
                disabled: saving,
                onChange: function (event) {
                  update('modelInvocable', event.target.checked)
                },
              }),
              h('span', { className: 'dsm-check-text' }, h('span', null, tr('field.modelInvocable'))),
            ),
            h(
              'label',
              { className: 'dsm-check' },
              h('input', {
                type: 'checkbox',
                checked: draft.userInvocable,
                disabled: saving,
                onChange: function (event) {
                  update('userInvocable', event.target.checked)
                },
              }),
              h('span', { className: 'dsm-check-text' }, h('span', null, tr('field.userInvocable'))),
            ),
          ),
          fieldShell(
            'field.body',
            '',
            h('textarea', {
              id: 'dsm-f-body',
              className: 'dsm-textarea dsm-textarea--body',
              rows: 10,
              value: draft.body,
              disabled: saving,
              placeholder: tr('field.bodyPlaceholder'),
              spellCheck: false,
              onChange: function (event) {
                update('body', event.target.value)
              },
            }),
            'body',
          ),
          h('p', { className: 'dsm-hint' }, tr('field.bodyHint')),
          generalErrors.length > 0
            ? h(
                'div',
                { className: 'dsm-errors', role: 'alert' },
                h('p', { className: 'dsm-label' }, tr('editor.errorsTitle')),
                generalErrors.map(function (message, index) {
                  return h('p', { key: 'general-' + index, className: 'dsm-error-item' }, message)
                }),
              )
            : null,
          blocking.length > 0
            ? h(
                'div',
                { className: 'dsm-errors', role: 'alert' },
                h('p', { className: 'dsm-label' }, tr('editor.conflictsTitle')),
                blocking.map(function (conflict, index) {
                  var roots = conflictRoots(conflict)
                  var kindKey = conflictKindKey(conflict && conflict.code)
                  return h(
                    'p',
                    { key: 'block-' + index, className: 'dsm-error-item' },
                    (kindKey ? tr(kindKey) + ': ' : '') + (str(conflict && conflict.message) || '') + (roots.length > 0 ? ' (' + tr('conflict.entries', { roots: roots.join(', ') }) + ')' : ''),
                  )
                }),
              )
            : null,
          forceable
            ? h(
                'label',
                { className: 'dsm-check' },
                h('input', {
                  type: 'checkbox',
                  checked: force,
                  disabled: saving,
                  onChange: function (event) {
                    setForce(event.target.checked)
                  },
                }),
                h('span', { className: 'dsm-check-text' }, h('span', null, tr('field.force')), h('span', { className: 'dsm-hint' }, tr('field.forceHint'))),
              )
            : null,
          blockingNotForceable ? h('p', { className: 'dsm-hint' }, tr('editor.forceOnly')) : null,
          warnings.length > 0
            ? h(
                'div',
                { className: 'dsm-errors dsm-errors--warn', role: 'status' },
                h('p', { className: 'dsm-label' }, tr('editor.warningsTitle')),
                warnings.map(function (warning, index) {
                  return h('p', { key: 'warn-' + index, className: 'dsm-warning-item' }, str(warning && (warning.message || warning.code)) || '')
                }),
              )
            : null,
          h(
            'div',
            { className: 'dsm-validation' + (validation && validation.errors.length === 0 && blocking.length === 0 ? ' dsm-validation--ok' : '') },
            validating ? h(Spinner) : null,
            h(
              'span',
              null,
              validateError
                ? validateError
                : validating
                  ? tr('editor.checking')
                  : errors.length > 0 || blocking.length > 0
                    ? tr('editor.invalid')
                    : validation
                      ? tr('editor.valid')
                      : '',
            ),
          ),
          saveError ? h('p', { className: 'dsm-note dsm-note--error', role: 'alert' }, saveError) : null,
          !writable && mode === 'create' ? h('p', { className: 'dsm-note dsm-note--warn', role: 'alert' }, tr('editor.noWritableRoots')) : null,
          h(
            'div',
            { className: 'dsm-editor-actions' },
            stale && mode === 'edit' && typeof props.onReload === 'function'
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsm-btn dsm-btn--ghost',
                    onClick: props.onReload,
                    disabled: saving,
                  },
                  tr('action.reload'),
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'dsm-btn dsm-btn--ghost',
                onClick: props.onCancel,
                disabled: saving,
              },
              tr('action.cancel'),
            ),
            h(
              'button',
              {
                type: 'submit',
                className: 'dsm-btn dsm-btn--accent',
                disabled: !canSave || !writable,
                'data-dsm': 'save',
              },
              saving ? h(Spinner) : null,
              saving ? tr('action.saving') : tr('action.save'),
            ),
          ),
        ),
        mode === 'edit' && props.source && props.source.kind === 'bundle'
          ? h(ResourcesPanel, {
              tr: tr,
              source: props.source,
              target: target,
              cwd: props.cwd,
              onChanged: function () {
                if (typeof props.onResourceChanged === 'function') props.onResourceChanged()
              },
            })
          : null,
      )
    }

    // -----------------------------------------------------------------------
    // Section component (created inside apply so it can close over the live
    // translator / cwd resolver without touching ctx from render).
    // -----------------------------------------------------------------------
    function makeSectionComponent(translate, getCwd) {
      return function SkillsSection(props) {
        ensureStyles()
        var tr = tOf(props, translate)

        var phaseState = React.useState('loading')
        var phase = phaseState[0]
        var setPhase = phaseState[1]
        var dataState = React.useState(null)
        var data = dataState[0]
        var setData = dataState[1]
        var loadErrorState = React.useState('')
        var loadError = loadErrorState[0]
        var setLoadError = loadErrorState[1]
        var tabState = React.useState('installed')
        var tab = tabState[0]
        var setTab = tabState[1]
        var queryState = React.useState('')
        var query = queryState[0]
        var setQuery = queryState[1]
        var filterState = React.useState('all')
        var filter = filterState[0]
        var setFilter = filterState[1]
        var sortState = React.useState('name')
        var sort = sortState[0]
        var setSort = sortState[1]
        var availFilterState = React.useState('all')
        var availFilter = availFilterState[0]
        var setAvailFilter = availFilterState[1]
        var rootFilterState = React.useState('all')
        var rootFilter = rootFilterState[0]
        var setRootFilter = rootFilterState[1]
        var libraryFilterState = React.useState('all')
        var libraryFilter = libraryFilterState[0]
        var setLibraryFilter = libraryFilterState[1]
        var viewerState = React.useState(null)
        var viewer = viewerState[0]
        var setViewer = viewerState[1]
        var selectionState = React.useState({})
        var selection = selectionState[0]
        var setSelection = selectionState[1]
        var bulkResultState = React.useState(null)
        var bulkResult = bulkResultState[0]
        var setBulkResult = bulkResultState[1]
        var trashConfirmState = React.useState(null)
        var trashConfirm = trashConfirmState[0]
        var setTrashConfirm = trashConfirmState[1]
        var trashBusyState = React.useState(null)
        var trashBusy = trashBusyState[0]
        var setTrashBusy = trashBusyState[1]
        var trashErrorIdState = React.useState(null)
        var trashErrorId = trashErrorIdState[0]
        var setTrashErrorId = trashErrorIdState[1]
        var trashErrorState = React.useState('')
        var trashError = trashErrorState[0]
        var setTrashError = trashErrorState[1]
        var editorState = React.useState(null)
        var editor = editorState[0]
        var setEditor = editorState[1]
        var confirmDeleteState = React.useState(null)
        var confirmDelete = confirmDeleteState[0]
        var setConfirmDelete = confirmDeleteState[1]
        var busyKeyState = React.useState(null)
        var busyKey = busyKeyState[0]
        var setBusyKey = busyKeyState[1]
        var refreshingState = React.useState(false)
        var refreshing = refreshingState[0]
        var setRefreshing = refreshingState[1]
        var rowErrorsState = React.useState({})
        var rowErrors = rowErrorsState[0]
        var setRowErrors = rowErrorsState[1]
        var rowForceState = React.useState({})
        var rowForce = rowForceState[0]
        var setRowForce = rowForceState[1]
        var confirmUpdateState = React.useState(null)
        var confirmUpdate = confirmUpdateState[0]
        var setConfirmUpdate = confirmUpdateState[1]
        var messageState = React.useState(null)
        var message = messageState[0]
        var setMessage = messageState[1]
        var mountedRef = React.useRef(true)
        var loadSeqRef = React.useRef(0)
        var editorSeqRef = React.useRef(0)
        var viewerSeqRef = React.useRef(0)
        var addRef = React.useRef(null)
        var rootRef = React.useRef(null)
        var refocusListRef = React.useRef(false)
        var cwdUsedRef = React.useRef(null)
        var editorBusyRef = React.useRef(false)

        React.useEffect(function () {
          mountedRef.current = true
          return function () {
            mountedRef.current = false
          }
        }, [])

        function setRowError(key, text) {
          setRowErrors(function (previous) {
            var next = merged({}, previous)
            if (text) next[key] = text
            else delete next[key]
            return next
          })
          setRowForce(function (previous) {
            var next = merged({}, previous)
            delete next[key]
            return next
          })
        }

        function setRowForceFlag(key, value) {
          setRowForce(function (previous) {
            var next = merged({}, previous)
            if (value) next[key] = true
            else delete next[key]
            return next
          })
        }

        function loadState(silent) {
          var seq = ++loadSeqRef.current
          if (!silent) setPhase('loading')
          var cwd = typeof getCwd === 'function' ? getCwd() : null
          cwdUsedRef.current = cwd
          return fetchJson(stateUrl(cwd))
            .then(function (response) {
              if (!mountedRef.current || seq !== loadSeqRef.current) return null
              var body = response.body
              if (response.ok && body && body.ok === true && body.roots !== undefined) {
                setData(body)
                setRowErrors({})
                setRowForce({})
                setConfirmDelete(null)
                setConfirmUpdate(null)
                setPhase('ready')
                setLoadError('')
                return body
              }
              var text = envelopeMessage(body)
              if (!text && response.status > 0) text = tr('error.http', { status: response.status })
              setLoadError(text || tr('error.load'))
              setPhase('error')
              return null
            })
            .then(null, function (error) {
              if (!mountedRef.current || seq !== loadSeqRef.current) return null
              setLoadError(networkMessage(error, tr))
              setPhase('error')
              return null
            })
        }

        React.useEffect(
          function () {
            loadState(false)
          },
          [],
        )

        React.useEffect(
          function () {
            var sessions = null
            try {
              sessions = ctx.get('sessions')
            } catch (error) {
              sessions = null
            }
            var list = sessions && sessions.list
            if (!list || typeof list.subscribe !== 'function') return undefined
            var unsubscribe = list.subscribe(function () {
              if (!mountedRef.current) return
              var next = typeof getCwd === 'function' ? getCwd() : null
              if (next === cwdUsedRef.current) return
              loadState(true)
            })
            return function () {
              if (typeof unsubscribe === 'function') unsubscribe()
            }
          },
          [],
        )

        React.useEffect(
          function () {
            if (editor === null && refocusListRef.current) {
              refocusListRef.current = false
              if (addRef.current && typeof addRef.current.focus === 'function') addRef.current.focus()
            }
          },
          [editor],
        )

        function refresh() {
          if (refreshing) return
          setRefreshing(true)
          setMessage(null)
          loadState(true).then(function (body) {
            if (!mountedRef.current) return
            setRefreshing(false)
            if (body) setMessage({ text: tr('status.refreshed'), tone: 'ok' })
          })
        }

        function startCreate() {
          var roots = writableRoots(data)
          if (roots.length === 0) return
          editorSeqRef.current += 1
          setConfirmDelete(null)
          setMessage(null)
          setEditor({
            seq: editorSeqRef.current,
            mode: 'create',
            status: 'ready',
            draft: {
              name: '',
              description: '',
              whenToUse: '',
              modelInvocable: true,
              userInvocable: true,
              kind: 'bundle',
              rootId: roots[0].id,
              body: '',
            },
          })
        }

        function startEdit(skill) {
          editorSeqRef.current += 1
          var seq = editorSeqRef.current
          setConfirmDelete(null)
          setMessage(null)
          setEditor({ seq: seq, mode: 'edit', status: 'loading', skill: skill, loadError: '' })
          var url =
            API_BASE +
            '/api/skill?rootId=' +
            encodeURIComponent(str(skill && skill.rootId)) +
            '&relPath=' +
            encodeURIComponent(str(skill && skill.relPath)) +
            (isAbsolutePath(cwd) ? '&cwd=' + encodeURIComponent(cwd) : '')
          fetchJson(url)
            .then(function (response) {
              if (!mountedRef.current || editorSeqRef.current !== seq) return
              var body = response.body
              if (response.ok && body && body.ok === true && body.skill && typeof body.skill === 'object') {
                var entry = body.skill
                setEditor({
                  seq: seq,
                  mode: 'edit',
                  status: 'ready',
                  skill: entry,
                  target: {
                    rootId: str(entry.rootId) || str(skill.rootId),
                    relPath: str(entry.relPath) || str(skill.relPath),
                    expectedSha256: str(entry.sha256) || str(skill.sha256),
                  },
                  draft: {
                    name: str(entry.name) || str(skill.name),
                    description: str(entry.description),
                    whenToUse: str(entry.whenToUse),
                    modelInvocable: entry.modelInvocable !== false,
                    userInvocable: entry.userInvocable !== false,
                    kind: str(entry.kind) || str(skill.kind),
                    rootId: str(entry.rootId) || str(skill.rootId),
                    body: stripFrontmatter(entry.content),
                  },
                })
                return
              }
              var text = envelopeMessage(body)
              setEditor({ seq: seq, mode: 'edit', status: 'error', skill: skill, loadError: text || tr('error.loadSkill') })
            })
            .then(null, function (error) {
              if (!mountedRef.current || editorSeqRef.current !== seq) return
              setEditor({ seq: seq, mode: 'edit', status: 'error', skill: skill, loadError: networkMessage(error, tr) })
            })
        }

        function closeEditor() {
          editorSeqRef.current += 1
          refocusListRef.current = true
          setEditor(null)
        }

        function handleSaved(body) {
          var conflict = forcedConflictMessage(body)
          var outcome = conflict
            ? { text: tr('status.savedWithConflicts'), tone: 'warn', detail: conflict }
            : registryOutcome(body && body.registry, tr)
          refocusListRef.current = true
          setEditor(null)
          setMessage({ text: outcome.text, tone: outcome.tone, detail: outcome.detail })
          loadState(true)
        }

        function deleteSkill(skill, key) {
          if (busyKey !== null) return
          setBusyKey(key)
          setRowError(key, '')
          postJson(withCwdPath('/api/delete', cwd), {
            rootId: str(skill && skill.rootId),
            relPath: str(skill && skill.relPath),
            expectedSha256: str(skill && skill.sha256),
          })
            .then(function (response) {
              if (!mountedRef.current) return
              var body = response.body || {}
              if (response.ok && body.ok === true) {
                setConfirmDelete(null)
                setMessage({ text: tr('status.deleted', { name: str(skill && skill.name) }), tone: 'ok' })
                return loadState(true)
              }
              var text = envelopeMessage(body) || tr('error.deleteFailed')
              setRowError(key, text)
              throw new Error('handled')
            })
            .then(null, function (error) {
              if (!mountedRef.current) return
              if (error && error.message === 'handled') return
              setRowError(key, networkMessage(error, tr))
            })
            .then(function () {
              if (!mountedRef.current) return
              setBusyKey(null)
            })
        }

        function installItem(library, item, options) {
          var opts = options || {}
          var key = 'install:' + str(library && library.id) + ':' + str(item && item.relPath)
          if (busyKey !== null) return
          setBusyKey(key)
          setRowError(key, '')
          var payload = {
            libraryId: str(library && library.id),
            relPath: str(item && item.relPath),
            overwrite: opts.overwrite === true,
            force: opts.force === true,
          }
          if (opts.expectedSha256) payload.expectedSha256 = opts.expectedSha256
          postJson(withCwdPath('/api/install', cwd), payload)
            .then(function (response) {
              if (!mountedRef.current) return
              var body = response.body || {}
              if (response.ok && body.ok === true) {
                setConfirmUpdate(null)
                var conflict = forcedConflictMessage(body)
                setMessage({
                  text: conflict
                    ? tr('status.installedWithConflicts', { name: str(item && item.name) })
                    : tr(payload.overwrite ? 'status.updated' : 'status.installed', { name: str(item && item.name) }),
                  tone: conflict ? 'warn' : 'ok',
                  detail: conflict || undefined,
                })
                return loadState(true)
              }
              var text = envelopeMessage(body) || tr('error.installFailed')
              setRowError(key, text)
              var code = body.error && typeof body.error.code === 'string' ? body.error.code : ''
              if (response.status === 409 && (code === 'duplicate-name' || code === 'alias-collision')) {
                setRowForceFlag(key, true)
              }
              return null
            })
            .then(null, function (error) {
              if (!mountedRef.current) return
              setRowError(key, networkMessage(error, tr))
            })
            .then(function () {
              if (!mountedRef.current) return
              setBusyKey(null)
            })
        }

        function startUpdate(library, item, key) {
          setConfirmUpdate(key)
        }

        function confirmUpdateInstall(library, item) {
          var installed = item && item.installed && typeof item.installed === 'object' ? item.installed : {}
          installItem(library, item, {
            overwrite: true,
            expectedSha256: str(installed.sha256),
          })
        }

        function cancelUpdate() {
          setConfirmUpdate(null)
        }

        function onDeleteStart(skill) {
          var key = str(skill && skill.id) || str(skill && skill.rootId) + ':' + str(skill && skill.relPath)
          setConfirmDelete(key)
          setRowError(key, '')
          setMessage(null)
        }

        function onDeleteCancel() {
          setConfirmDelete(null)
        }

        function onDeleteConfirm(skill) {
          var key = str(skill && skill.id) || str(skill && skill.rootId) + ':' + str(skill && skill.relPath)
          deleteSkill(skill, key)
        }

        function startView(skill) {
          viewerSeqRef.current += 1
          var seq = viewerSeqRef.current
          setConfirmDelete(null)
          setConfirmUpdate(null)
          setMessage(null)
          setEditor(null)
          setViewer({ seq: seq, status: 'loading', skill: skill, detail: null, error: '' })
          var url = withCwdPath(
            API_BASE +
              '/api/skill?rootId=' +
              encodeURIComponent(str(skill && skill.rootId)) +
              '&relPath=' +
              encodeURIComponent(str(skill && skill.relPath)),
            cwd,
          )
          fetchJson(url)
            .then(function (response) {
              if (!mountedRef.current || viewerSeqRef.current !== seq) return
              var body = response.body
              if (response.ok && body && body.ok === true && body.skill && typeof body.skill === 'object') {
                setViewer({ seq: seq, status: 'ready', skill: skill, detail: body.skill, error: '' })
                return
              }
              var text = envelopeMessage(body)
              if (!text && response.status > 0) text = tr('viewer.error.http', { status: response.status })
              setViewer({ seq: seq, status: 'error', skill: skill, detail: null, error: text || tr('viewer.loadError') })
            })
            .then(null, function (error) {
              if (!mountedRef.current || viewerSeqRef.current !== seq) return
              setViewer({ seq: seq, status: 'error', skill: skill, detail: null, error: networkMessage(error, tr) })
            })
        }

        function closeViewer() {
          viewerSeqRef.current += 1
          setViewer(null)
        }

        function findInstalledByRelPath(rootId, relPath) {
          var list = arr(data && data.skills)
          for (var i = 0; i < list.length; i += 1) {
            var skill = list[i]
            if (skill && str(skill.rootId) === str(rootId) && str(skill.relPath) === str(relPath)) return skill
          }
          return null
        }

        function restoreEntry(entry, options) {
          var opts = options || {}
          if (busyKey !== null) return
          var id = str(entry && entry.id)
          if (!id) return
          var name = str(entry && entry.name) || str(entry && entry.relPath) || id
          setBusyKey('restore:' + id)
          setTrashBusy(id)
          setTrashErrorId(id)
          setTrashError('')
          setMessage(null)
          var payload = { id: id }
          if (opts.overwrite === true) {
            payload.overwrite = true
            payload.expectedSha256 = str(opts.expectedSha256)
          }
          postJson(withCwdPath('/api/restore', cwd), payload)
            .then(function (response) {
              if (!mountedRef.current) return
              var body = response.body || {}
              if (response.ok && body.ok === true) {
                setTrashConfirm(null)
                setTrashError('')
                setMessage({ text: tr('trash.restored', { name: name }), tone: 'ok' })
                return loadState(true)
              }
              setTrashError(envelopeMessage(body) || tr('trash.failed', { name: name }))
              return null
            })
            .then(null, function (error) {
              if (!mountedRef.current) return
              setTrashError(networkMessage(error, tr))
            })
            .then(function () {
              if (!mountedRef.current) return
              setBusyKey(null)
              setTrashBusy(null)
            })
        }

        function requestRestore(entry) {
          if (busyKey !== null || !entry) return
          var existing = findInstalledByRelPath(entry.rootId, entry.relPath)
          if (existing) {
            setTrashConfirm(entry)
            setMessage(null)
            return
          }
          restoreEntry(entry, {})
        }

        function confirmRestore(entry) {
          if (busyKey !== null || !entry) return
          var existing = findInstalledByRelPath(entry.rootId, entry.relPath)
          if (!existing) {
            setTrashConfirm(null)
            restoreEntry(entry, {})
            return
          }
          restoreEntry(entry, { overwrite: true, expectedSha256: str(existing.sha256) })
        }

        function selectionKeyFor(libraryId, item) {
          return 'install:' + str(libraryId) + ':' + (str(item && item.relPath) || str(item && item.name))
        }

        function toggleSelection(library, item) {
          var key = selectionKeyFor(library && library.id, item)
          setSelection(function (previous) {
            var next = merged({}, previous)
            if (next[key]) delete next[key]
            else next[key] = true
            return next
          })
          setBulkResult(null)
        }

        function toggleAllSelection(library, value) {
          var libraryId = str(library && library.id)
          var list = arr(library && library.skills)
          setSelection(function (previous) {
            var next = merged({}, previous)
            for (var i = 0; i < list.length; i += 1) {
              var item = list[i]
              var status = str(item && item.status)
              if (status === 'installed' || status === 'invalid') continue
              var key = selectionKeyFor(libraryId, item)
              if (value) next[key] = true
              else delete next[key]
            }
            return next
          })
          setBulkResult(null)
        }

        function clearSelectionFor(libraryId) {
          var prefix = 'install:' + str(libraryId) + ':'
          setSelection(function (previous) {
            var next = {}
            for (var key in previous) {
              if (!hasOwn(previous, key)) continue
              if (key.indexOf(prefix) !== 0) next[key] = previous[key]
            }
            return next
          })
        }

        function bulkInstall(library, items) {
          var list = arr(items)
          if (list.length === 0 || busyKey !== null) return
          var libraryId = str(library && library.id)
          setBusyKey('bulk:' + libraryId)
          setMessage(null)
          setBulkResult(null)
          var payloadItems = []
          for (var i = 0; i < list.length; i += 1) {
            var item = list[i]
            var itemPayload = { relPath: str(item && item.relPath) }
            var status = str(item && item.status)
            if (status === 'update') {
              var installed = item && item.installed && typeof item.installed === 'object' ? item.installed : {}
              itemPayload.overwrite = true
              itemPayload.expectedSha256 = str(installed.sha256)
            } else if (status === 'conflict') {
              itemPayload.force = true
            }
            payloadItems.push(itemPayload)
          }
          postJson(withCwdPath('/api/install-batch', cwd), { libraryId: libraryId, items: payloadItems })
            .then(function (response) {
              if (!mountedRef.current) return null
              var body = response.body || {}
              if (response.ok && body.ok === true && isArray(body.results)) {
                var results = body.results
                var okCount = 0
                var failed = 0
                var errors = {}
                var forces = {}
                for (var r = 0; r < results.length; r += 1) {
                  var result = results[r] || {}
                  var rowKey = 'install:' + libraryId + ':' + str(result.relPath)
                  if (result.ok === true) {
                    okCount += 1
                    continue
                  }
                  failed += 1
                  var errorPayload = result.error && typeof result.error === 'object' ? result.error : null
                  var message = errorPayload ? str(errorPayload.message) : str(result.error)
                  if (!message) message = tr('error.installFailed')
                  errors[rowKey] = message
                  var errorCode = errorPayload ? str(errorPayload.code) : ''
                  if (result.status === 409 && (errorCode === 'duplicate-name' || errorCode === 'alias-collision')) {
                    forces[rowKey] = true
                  }
                }
                setBulkResult({ libraryId: libraryId, results: results, ok: okCount, failed: failed })
                setMessage({
                  text: tr(failed > 0 ? 'available.bulkSummary' : 'available.bulkDone', { ok: okCount, count: results.length, failed: failed }),
                  tone: failed > 0 ? 'warn' : 'ok',
                })
                clearSelectionFor(libraryId)
                return loadState(true).then(function () {
                  if (!mountedRef.current) return
                  if (Object.keys(errors).length > 0) setRowErrors(errors)
                  if (Object.keys(forces).length > 0) setRowForce(forces)
                })
              }
              setMessage({
                text: envelopeMessage(body) || tr('error.installFailed'),
                tone: 'error',
              })
              return null
            })
            .then(null, function (error) {
              if (!mountedRef.current) return
              setMessage({ text: networkMessage(error, tr), tone: 'error' })
            })
            .then(function () {
              if (!mountedRef.current) return
              setBusyKey(null)
            })
        }

        function onKeyDown(event) {
          if (!event || event.key !== 'Escape') return
          if (editor !== null) {
            if (editorBusyRef.current) return
            event.preventDefault()
            event.stopPropagation()
            closeEditor()
            return
          }
          if (viewer !== null) {
            event.preventDefault()
            event.stopPropagation()
            closeViewer()
            return
          }
          if (busyKey !== null) return
          if (trashConfirm !== null) {
            event.preventDefault()
            event.stopPropagation()
            setTrashConfirm(null)
            return
          }
          if (confirmDelete !== null) {
            event.preventDefault()
            event.stopPropagation()
            setConfirmDelete(null)
            return
          }
          if (confirmUpdate !== null) {
            event.preventDefault()
            event.stopPropagation()
            setConfirmUpdate(null)
          }
        }

        var roots = writableRoots(data)
        var cwd = typeof getCwd === 'function' ? getCwd() : null
        var canAdd = phase === 'ready' && roots.length > 0 && editor === null
        var heroActions = []
        if (editor === null && viewer === null) {
          heroActions.push(
            h(
              'button',
              {
                key: 'refresh',
                type: 'button',
                className: 'dsm-btn dsm-btn--ghost',
                onClick: refresh,
                disabled: refreshing || phase === 'loading' || busyKey !== null,
                'aria-label': tr('aria.refresh'),
                title: tr('action.refresh'),
                'data-dsm': 'refresh',
              },
              refreshing ? h(Spinner) : h(IconRefresh),
              refreshing ? tr('refreshing') : tr('action.refresh'),
            ),
          )
          heroActions.push(
            h(
              'button',
              {
                key: 'add',
                ref: addRef,
                type: 'button',
                className: 'dsm-btn dsm-btn--accent',
                onClick: startCreate,
                disabled: !canAdd,
                title: roots.length === 0 ? tr('editor.noWritableRoots') : tr('aria.add'),
                'aria-label': tr('aria.add'),
                'data-dsm': 'add-skill',
              },
              h(IconPlus),
              tr('action.add'),
            ),
          )
        }

        var resolutionMapsView = resolutionMaps(data && data.resolution)
        var servedKnown = resolutionMapsView.served !== null
        var effectiveFilter = filter === 'served' && !servedKnown ? 'all' : filter
        var rootIdsAvailable = {}
        var rootList = arr(data && data.roots)
        for (var ri = 0; ri < rootList.length; ri += 1) {
          if (rootList[ri] && typeof rootList[ri].id === 'string') rootIdsAvailable[rootList[ri].id] = true
        }
        var effectiveRootFilter = rootFilter !== 'all' && hasOwn(rootIdsAvailable, rootFilter) ? rootFilter : 'all'
        var libraryIdsAvailable = {}
        var libraryList = arr(data && data.libraries)
        for (var li = 0; li < libraryList.length; li += 1) {
          if (libraryList[li] && typeof libraryList[li].id === 'string') libraryIdsAvailable[libraryList[li].id] = true
        }
        var effectiveLibraryFilter = libraryFilter !== 'all' && hasOwn(libraryIdsAvailable, libraryFilter) ? libraryFilter : 'all'
        var content = null
        if (editor !== null) {
          if (editor.status === 'loading') {
            content = h(
              'div',
              { className: 'dsm-loading', role: 'status' },
              h(Spinner),
              h('span', null, tr('editor.loading')),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsm-btn dsm-btn--sm dsm-btn--ghost',
                  onClick: closeEditor,
                  style: { marginLeft: 'auto' },
                },
                tr('action.cancel'),
              ),
            )
          } else if (editor.status === 'error') {
            content = h(
              'div',
              { className: 'dsm-card dsm-card--pad', role: 'alert' },
              h('p', { className: 'dsm-note dsm-note--error' }, editor.loadError || tr('error.loadSkill')),
              h(
                'div',
                { className: 'dsm-editor-actions' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsm-btn dsm-btn--ghost',
                    onClick: closeEditor,
                  },
                  tr('action.cancel'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsm-btn dsm-btn--accent',
                    onClick: function () {
                      startEdit(editor.skill)
                    },
                  },
                  tr('action.retry'),
                ),
              ),
            )
          } else {
            content = h(SkillEditor, {
              key: 'editor-' + String(editor.seq),
              tr: tr,
              mode: editor.mode,
              draft: editor.draft,
              source: editor.mode === 'edit' ? editor.skill || null : null,
              target: editor.target || {},
              roots: roots,
              cwd: cwd,
              onCancel: closeEditor,
              onSaved: handleSaved,
              onResourceChanged: function () {
                loadState(true)
              },
              onBusyChange: function (busy) {
                editorBusyRef.current = busy === true
              },
              onReload: function () {
                if (editor && editor.mode === 'edit' && editor.skill) startEdit(editor.skill)
              },
            })
          }
        } else if (viewer !== null) {
          content = h(SkillViewer, {
            key: 'viewer-' + String(viewer.seq),
            tr: tr,
            skill: viewer.skill,
            detail: viewer.detail,
            loading: viewer.status === 'loading',
            error: viewer.error || '',
            resolutionMaps: resolutionMapsView,
            onClose: closeViewer,
            onRetry: function () {
              if (viewer && viewer.skill) startView(viewer.skill)
            },
            onEdit: function (skill) {
              closeViewer()
              startEdit(skill)
            },
          })
        } else if (phase === 'loading') {
          content = h(
            'div',
            { className: 'dsm-loading', role: 'status' },
            h(Spinner),
            h('span', null, tr('loading')),
          )
        } else if (phase === 'error') {
          content = h(
            'div',
            { className: 'dsm-card dsm-card--pad', role: 'alert' },
            h('h2', { className: 'dsm-editor-title' }, tr('error.title')),
            h('p', { className: 'dsm-note dsm-note--error' }, loadError || tr('error.load')),
            h(
              'div',
              { className: 'dsm-editor-actions' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsm-btn dsm-btn--accent',
                  onClick: function () {
                    loadState(false)
                  },
                },
                tr('action.retry'),
              ),
            ),
          )
        } else {
          content = h(
            React.Fragment,
            null,
            h(Stats, { tr: tr, data: data }),
            h(
              'div',
              { className: 'dsm-toolbar' },
              h(
                'div',
                { className: 'dsm-search' },
                h('span', { className: 'dsm-search-icon' }, h(IconSearch)),
                h('input', {
                  className: 'dsm-input',
                  type: 'search',
                  value: query,
                  placeholder: tr('search.placeholder'),
                  'aria-label': tr('search.label'),
                  onChange: function (event) {
                    setQuery(event.target.value)
                  },
                  onKeyDown: function (event) {
                    if (event.key === 'Escape' && query) {
                      event.preventDefault()
                      event.stopPropagation()
                      setQuery('')
                    }
                  },
                  'data-dsm': 'search',
                }),
                query
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'dsm-search-clear',
                        onClick: function () {
                          setQuery('')
                        },
                        'aria-label': tr('action.clearSearch'),
                        title: tr('action.clearSearch'),
                      },
                      h(IconX),
                    )
                  : null,
              ),
              h(Tabs, { tr: tr, value: tab, onChange: setTab }),
            ),
            h(
              'div',
              { className: 'dsm-toolbar-filters' },
              tab === 'installed'
                ? [
                    h(
                      'label',
                      { key: 'filter', className: 'dsm-filter' },
                      h('span', { className: 'dsm-filter-label' }, tr('filter.label')),
                      h(
                        'select',
                        {
                          className: 'dsm-select dsm-select--sm',
                          value: effectiveFilter,
                          onChange: function (event) {
                            setFilter(event.target.value)
                          },
                          'aria-label': tr('filter.label'),
                          'data-dsm': 'filter',
                        },
                        [
                          h('option', { key: 'all', value: 'all' }, tr('filter.all')),
                          h('option', { key: 'shadowed', value: 'shadowed' }, tr('filter.shadowed')),
                          servedKnown ? h('option', { key: 'served', value: 'served' }, tr('filter.served')) : null,
                          h('option', { key: 'invalid', value: 'invalid' }, tr('filter.invalid')),
                          h('option', { key: 'writable', value: 'writable' }, tr('filter.writable')),
                        ],
                      ),
                    ),
                    h(
                      'label',
                      { key: 'root', className: 'dsm-filter' },
                      h('span', { className: 'dsm-filter-label' }, tr('filter.root')),
                      h(
                        'select',
                        {
                          className: 'dsm-select dsm-select--sm',
                          value: effectiveRootFilter,
                          onChange: function (event) {
                            setRootFilter(event.target.value)
                          },
                          'aria-label': tr('filter.root'),
                          'data-dsm': 'root-filter',
                        },
                        [
                          h('option', { key: 'all', value: 'all' }, tr('filter.allRoots')),
                          arr(data && data.roots).map(function (root) {
                            if (!root || typeof root.id !== 'string') return null
                            return h('option', { key: root.id, value: root.id }, str(root.label) || root.id)
                          }),
                        ],
                      ),
                    ),
                    h(
                      'label',
                      { key: 'sort', className: 'dsm-filter' },
                      h('span', { className: 'dsm-filter-label' }, tr('sort.label')),
                      h(
                        'select',
                        {
                          className: 'dsm-select dsm-select--sm',
                          value: sort,
                          onChange: function (event) {
                            setSort(event.target.value)
                          },
                          'aria-label': tr('sort.label'),
                          'data-dsm': 'sort',
                        },
                        [
                          h('option', { key: 'name', value: 'name' }, tr('sort.name')),
                          h('option', { key: 'updated', value: 'updated' }, tr('sort.updated')),
                        ],
                      ),
                    ),
                  ]
                : [
                    h(
                      'label',
                      { key: 'avail-filter', className: 'dsm-filter' },
                      h('span', { className: 'dsm-filter-label' }, tr('available.filter.label')),
                      h(
                        'select',
                        {
                          className: 'dsm-select dsm-select--sm',
                          value: availFilter,
                          onChange: function (event) {
                            setAvailFilter(event.target.value)
                          },
                          'aria-label': tr('available.filter.label'),
                          'data-dsm': 'avail-filter',
                        },
                        [
                          h('option', { key: 'all', value: 'all' }, tr('available.filter.all')),
                          h('option', { key: 'updates', value: 'updates' }, tr('available.filter.updates')),
                          h('option', { key: 'installable', value: 'installable' }, tr('available.filter.installable')),
                          h('option', { key: 'invalid', value: 'invalid' }, tr('available.filter.invalid')),
                        ],
                      ),
                    ),
                    arr(data && data.libraries).length > 0
                      ? h(
                          'label',
                          { key: 'library', className: 'dsm-filter' },
                          h('span', { className: 'dsm-filter-label' }, tr('available.filter.library')),
                          h(
                            'select',
                            {
                              className: 'dsm-select dsm-select--sm',
                              value: effectiveLibraryFilter,
                              onChange: function (event) {
                                setLibraryFilter(event.target.value)
                              },
                              'aria-label': tr('available.filter.library'),
                              'data-dsm': 'library-filter',
                            },
                            [
                              h('option', { key: 'all', value: 'all' }, tr('available.filter.allLibraries')),
                              arr(data && data.libraries).map(function (library) {
                                if (!library || typeof library.id !== 'string') return null
                                return h('option', { key: library.id, value: library.id }, str(library.label) || library.id)
                              }),
                            ],
                          ),
                        )
                      : null,
                  ],
            ),
            tab === 'installed' && !servedKnown && data && data.resolution
              ? h('p', { className: 'dsm-toolbar-note' }, tr('resolution.hostScopeUnknown'))
              : null,
            tab === 'installed'
              ? h(InstalledTab, {
                  tr: tr,
                  data: data,
                  query: query,
                  resolutionMaps: resolutionMapsView,
                  filter: effectiveFilter,
                  rootFilter: effectiveRootFilter,
                  sort: sort,
                  confirmDelete: confirmDelete,
                  busyKey: busyKey,
                  rowErrors: rowErrors,
                  trashConfirm: trashConfirm ? str(trashConfirm.id) : null,
                  trashBusy: trashBusy,
                  trashErrorId: trashErrorId,
                  trashError: trashError,
                  onRestore: requestRestore,
                  onRestoreConfirm: confirmRestore,
                  onRestoreCancel: function () {
                    setTrashConfirm(null)
                  },
                  onView: startView,
                  onEdit: startEdit,
                  onDeleteStart: onDeleteStart,
                  onDeleteCancel: onDeleteCancel,
                  onDeleteConfirm: onDeleteConfirm,
                })
              : h(AvailableTab, {
                  tr: tr,
                  data: data,
                  query: query,
                  cwd: cwd,
                  availFilter: availFilter,
                  libraryFilter: effectiveLibraryFilter,
                  selection: selection,
                  bulkResult: bulkResult,
                  busyKey: busyKey,
                  confirmUpdate: confirmUpdate,
                  rowErrors: rowErrors,
                  rowForce: rowForce,
                  onInstall: installItem,
                  onUpdateStart: startUpdate,
                  onUpdateConfirm: confirmUpdateInstall,
                  onUpdateCancel: cancelUpdate,
                  onToggleSelect: toggleSelection,
                  onToggleAll: toggleAllSelection,
                  onClearSelection: function (library) {
                    clearSelectionFor(str(library && library.id))
                  },
                  onBulkInstall: bulkInstall,
                }),
          )
        }

        var messages = []
        if (message) {
          messages.push(
            h(LiveMessage, {
              key: 'status',
              tr: tr,
              message: message,
              onDismiss: function () {
                setMessage(null)
              },
            }),
          )
        }

        return h(
          'div',
          {
            ref: rootRef,
            className: 'dsm-root',
            role: 'region',
            onKeyDown: onKeyDown,
            'aria-labelledby': 'dsm-skills-title',
            'aria-busy': phase === 'loading' || refreshing || busyKey !== null ? 'true' : 'false',
            'data-dsm': 'skills-root',
          },
          h(
            'div',
            { className: 'dsm-hero' },
            h(
              'div',
              { className: 'dsm-hero-main' },
              h('p', { className: 'dsm-eyebrow' }, tr('section.eyebrow')),
              h('h2', { className: 'dsm-title', id: 'dsm-skills-title' }, tr('section.label')),
              h('p', { className: 'dsm-subtitle' }, tr('section.subtitle')),
            ),
            heroActions.length > 0 ? h('div', { className: 'dsm-hero-actions', role: 'group', 'aria-label': tr('aria.section') }, heroActions) : null,
          ),
          messages,
          content,
        )
      }
    }

    // -----------------------------------------------------------------------
    // apply(ctx) — defensive: never throw, register once, graceful fallbacks.
    // -----------------------------------------------------------------------
    function apply(ctx) {
    // -----------------------------------------------------------------------
    // Version information — the My Plugins right-hand rail card.
    // -----------------------------------------------------------------------
    var VERSION_CSS = [
      '.dsm-version{display:flex;flex-direction:column;gap:12px;min-width:0;max-width:720px;margin-top:24px;padding-top:20px;border-top:.5px solid var(--dsw-alias-border-l2)}',
      '.dsm-version__head{display:flex;align-items:center;justify-content:space-between;gap:12px}',
      '.dsm-version__title{margin:0;font-size:13px;font-weight:600;line-height:20px;color:var(--dsw-alias-label-primary)}',
      '.dsm-version__check{display:inline-flex;align-items:center;gap:6px;flex:0 0 auto;padding:4px 8px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:18px;cursor:pointer}',
      '.dsm-version__check:disabled{opacity:.5;cursor:default}',
      '.dsm-version__check:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.dsm-version__panel{display:flex;align-items:center;gap:12px;padding:12px 14px;border:.5px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-2)}',
      '.dsm-version__glyph{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:28px;height:28px;border-radius:50%;background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 14%,transparent);color:var(--dsw-alias-state-success-primary)}',
      '.dsm-version__glyph[data-tone="info"]{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,transparent);color:var(--dsw-alias-brand-primary)}',
      '.dsm-version__glyph[data-tone="warn"]{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 16%,transparent);color:var(--dsw-alias-state-warn-primary)}',
      '.dsm-version__glyph[data-tone="error"]{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 14%,transparent);color:var(--dsw-alias-state-error-primary)}',
      '.dsm-version__text{display:grid;gap:2px;min-width:0}',
      '.dsm-version__status{font-size:13px;font-weight:500;line-height:20px;color:var(--dsw-alias-label-primary)}',
      '.dsm-version__sub{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}',
      '.dsm-version__facts{display:flex;flex-wrap:wrap;gap:12px 40px;margin:0}',
      '.dsm-version__fact{display:grid;gap:2px}',
      '.dsm-version__fact dt{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}',
      '.dsm-version__fact dd{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}',
      '.dsm-version__footer{display:grid;gap:6px}',
      '.dsm-version__link{justify-self:start;font-size:12px;line-height:18px;color:var(--dsw-alias-brand-primary);text-decoration:none}',
      '.dsm-version__note{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dsm-version__spinner{box-sizing:border-box;width:14px;height:14px;border:2px solid var(--dsw-alias-state-idle-primary,var(--dsw-alias-border-l2));border-top-color:var(--dsw-alias-label-primary);border-radius:50%;animation:dsm-version-spin .8s linear infinite}',
      '@keyframes dsm-version-spin{to{transform:rotate(360deg)}}',
      '@media (hover:hover){.dsm-version__check:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}.dsm-version__link:hover{text-decoration:underline}}',
      '@media (prefers-reduced-motion:reduce){.dsm-version__spinner{animation:none}}',
      '.dsm-version--rail{max-width:none;margin-top:0;padding-top:0;border-top:0;gap:10px}',
    ].join('')

    function pad2(value) {
      return String(value).padStart(2, '0')
    }

    /** Local wall-clock time of a check, as 24-hour HH:MM. */
    function formatCheckedAt(milliseconds) {
      var date = new Date(milliseconds)
      return pad2(date.getHours()) + ':' + pad2(date.getMinutes())
    }

    /** Fill `{name}` placeholders in one localized message. */
    function localized(t, key, values) {
      var message = t(key)
      var names = Object.keys(values || {})
      for (var i = 0; i < names.length; i += 1) message = message.replace('{' + names[i] + '}', String(values[names[i]]))
      return message
    }

    /** Inline refresh glyph; built when rendered so the module factory never calls h at load time. */
    function RefreshGlyph() {
      return h('svg', { viewBox: '0 0 16 16', width: 13, height: 13, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('path', { d: 'M13 8a5 5 0 1 1-1.5-3.6' }),
        h('path', { d: 'M13.4 2.8v3h-3' }),
      )
    }

    var VERSION_GLYPH_PATHS = {
      ok: [['path', { key: 'check', d: 'M3.2 8.4l3 3 6.6-6.8' }]],
      info: [
        ['path', { key: 'shaft', d: 'M8 2.6v8.2' }],
        ['path', { key: 'head', d: 'M4.8 7.6L8 10.8l3.2-3.2' }],
        ['path', { key: 'base', d: 'M3 13.4h10' }],
      ],
      warn: [
        ['path', { key: 'triangle', d: 'M8 2.4l6 10.4H2z' }],
        ['path', { key: 'mark', d: 'M8 6.2v3.4' }],
        ['circle', { key: 'dot', cx: 8, cy: 11.6, r: 0.6, fill: 'currentColor', stroke: 'none' }],
      ],
      error: [
        ['circle', { key: 'circle', cx: 8, cy: 8, r: 5.6 }],
        ['path', { key: 'x1', d: 'M5.8 5.8l4.4 4.4' }],
        ['path', { key: 'x2', d: 'M10.2 5.8l-4.4 4.4' }],
      ],
    }

    function VersionGlyph(props) {
      var paths = VERSION_GLYPH_PATHS[props.tone] || VERSION_GLYPH_PATHS.warn
      return h('span', { className: 'dsm-version__glyph', 'data-tone': props.tone, 'aria-hidden': 'true' },
        h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' },
          paths.map(function (entry) { return h(entry[0], entry[1]) })),
      )
    }

    /**
     * Version information on the bundle's Plugins page. The Host asks npm for
     * the latest release; this card compares it with the running package and
     * lets the user ask again. A linked local copy is never replaced here.
     */
    function VersionInformation(props) {
      var t = props.t
      var rail = props.variant === 'rail'
      var resultState = React.useState(null)
      var result = resultState[0]
      var setResult = resultState[1]
      var failedState = React.useState(false)
      var failed = failedState[0]
      var setFailed = failedState[1]
      var busyState = React.useState(true)
      var busy = busyState[0]
      var setBusy = busyState[1]
      var sequence = React.useRef(0)

      function load(refresh) {
        var current = ++sequence.current
        setBusy(true)
        setFailed(false)
        fetch(VERSION_ENDPOINT + (refresh ? '?refresh=1' : ''), { headers: { accept: 'application/json' } })
          .then(function (response) {
            if (!response.ok) throw new Error('HTTP ' + response.status)
            return response.json()
          })
          .then(function (value) {
            if (current !== sequence.current) return
            setResult(value)
          })
          .catch(function () {
            if (current !== sequence.current) return
            setFailed(true)
          })
          .then(function () {
            if (current === sequence.current) setBusy(false)
          })
      }

      React.useEffect(function () {
        load(false)
        return function () {
          sequence.current += 1
        }
      }, [])

      var tone = 'ok'
      var title = t('versionChecking')
      var sub = null
      var checkedAt = result !== null && typeof result === 'object' && isFinite(result.checkedAt)
        ? formatCheckedAt(result.checkedAt)
        : null
      if (failed) {
        tone = 'error'
        title = t('versionUnreachable')
        sub = t('versionUnreachableDetail')
      } else if (result !== null && typeof result === 'object') {
        if (result.status === 'update-available') {
          tone = 'info'
          title = localized(t, 'versionAvailable', { version: result.latest })
          sub = checkedAt === null ? null : localized(t, 'versionLastChecked', { time: checkedAt })
        } else if (result.status === 'ahead') {
          tone = 'info'
          title = t('versionAhead')
          sub = localized(t, 'versionAheadDetail', { current: result.current, latest: result.latest })
        } else if (result.status === 'unpublished') {
          tone = 'warn'
          title = t('versionUnpublished')
          sub = t('versionUnpublishedDetail')
        } else if (result.status === 'unknown') {
          tone = 'warn'
          title = t('versionUnknown')
          sub = localized(t, 'versionUnknownDetail', { current: result.current, latest: result.latest })
        } else if (result.status === 'unreachable') {
          tone = 'error'
          title = t('versionUnreachable')
          sub = t('versionUnreachableDetail')
        } else {
          title = t('versionUpToDate')
          sub = checkedAt === null ? null : localized(t, 'versionLastChecked', { time: checkedAt })
        }
      }

      var hasResult = result !== null && typeof result === 'object'
      var showLatest = hasResult && typeof result.latest === 'string'
      var showCurrent = hasResult && typeof result.current === 'string'
      var facts = (rail ? showLatest : showCurrent)
        ? h('dl', { className: 'dsm-version__facts' },
            rail ? null : h('div', { className: 'dsm-version__fact' }, h('dt', null, t('versionCurrent')), h('dd', null, result.current)),
            showLatest ? h('div', { className: 'dsm-version__fact' }, h('dt', null, t('versionLatest')), h('dd', null, result.latest)) : null,
          )
        : null
      var footer = hasResult && result.status === 'update-available'
        ? h('div', { className: 'dsm-version__footer' },
            typeof result.releaseUrl === 'string'
              ? h('a', { className: 'dsm-version__link', href: result.releaseUrl, target: '_blank', rel: 'noopener noreferrer' }, t('versionRelease'))
              : null,
            h('p', { className: 'dsm-version__note' }, t('versionLinkedNote')),
          )
        : null

      return h('div', {
        className: rail ? 'dsm-version dsm-version--rail' : 'dsm-version',
        'data-plugin-version-check': busy && result === null ? 'checking' : failed ? 'error' : (hasResult && typeof result.status === 'string' ? result.status : 'unknown'),
      },
        h('style', null, VERSION_CSS),
        h('div', { className: 'dsm-version__head' },
          h('h4', { className: 'dsm-version__title' }, t(rail ? 'versionRailTitle' : 'versionTitle')),
          h('button', { type: 'button', className: 'dsm-version__check', disabled: busy, onClick: function () { load(true) } },
            h(RefreshGlyph),
            h('span', null, busy ? t('versionChecking') : t('versionCheck')),
          ),
        ),
        h('div', { className: 'dsm-version__panel', role: 'status', 'aria-live': 'polite' },
          busy && result === null
            ? h('span', { className: 'dsm-version__spinner', 'aria-hidden': 'true' })
            : h(VersionGlyph, { tone: tone }),
          h('div', { className: 'dsm-version__text' },
            h('span', { className: 'dsm-version__status' }, title),
            sub === null ? null : h('span', { className: 'dsm-version__sub' }, sub),
          ),
        ),
        facts,
        footer,
      )
    }

    var VERSION_RAIL_SELECTOR = '[data-plugin-detail="' + PACKAGE_NAME + '"] [data-package-info]'

    /**
     * The plugin page owns the right-hand version rail but declares no slot inside
     * it. Mount the status card as the rail's last child, after the native version
     * facts, so it stays beside the settings instead of scrolling below the form.
     */
    function VersionRail(props) {
      var t = props.t
      var mountState = React.useState(null)
      var mount = mountState[0]
      var setMount = mountState[1]
      React.useEffect(function () {
        if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return undefined
        var aside = document.querySelector(VERSION_RAIL_SELECTOR)
        if (aside === null || typeof aside.append !== 'function') return undefined
        var container = document.createElement('div')
        container.className = 'dsm-version-rail'
        container.setAttribute('data-plugin-version-rail', '')
        aside.append(container)
        setMount(container)
        return function () {
          if (typeof container.remove === 'function') container.remove()
        }
      }, [])
      if (mount === null) return null
      return ReactDOM.createPortal(h(VersionInformation, { t: t, variant: 'rail' }), mount)
    }

    // -----------------------------------------------------------------------
    // apply(ctx) — defensive: never throw, register once, graceful fallbacks.
    // -----------------------------------------------------------------------
      var slots = null
      try {
        slots = ctx.get('slots')
      } catch (error) {
        slots = null
      }
      if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return

      // Optional locale service: declare the namespace only when a face exists
      // (the renderer throws for an entry that declares an unprovided namespace).
      var localeFace = null
      try {
        var locale = ctx.get('locale')
        if (locale && typeof locale.bind === 'function' && typeof locale.register === 'function') localeFace = locale
      } catch (error) {
        localeFace = null
      }
      var localeOption = localeFace === null ? {} : { locale: NS }

      var dictionariesRegistered = false
      function ensureDictionary() {
        if (dictionariesRegistered) return
        dictionariesRegistered = true
        var live = null
        try {
          live = ctx.get('locale')
        } catch (error) {
          live = null
        }
        if (!live || typeof live.register !== 'function') return
        var register = function () {
          try {
            return live.register(NS, { zh: zh, en: en })
          } catch (error) {
            // A client reload can re-run apply while the previous registration
            // still stands; the equal dictionaries already in place stay valid.
            return undefined
          }
        }
        try {
          if (typeof ctx.effect === 'function') ctx.effect(register)
          else register()
        } catch (error) {
          /* dictionary registration is best-effort */
        }
      }
      ensureDictionary()

      function translate(key, params) {
        ensureDictionary()
        var live = null
        try {
          live = ctx.get('locale')
        } catch (error) {
          live = null
        }
        if (live && typeof live.bind === 'function') {
          try {
            var bound = live.bind(NS)
            var text = params === undefined ? bound(key) : bound(key, params)
            if (typeof text === 'string' && text !== key) return text
          } catch (error) {
            /* fall back to the local dictionary */
          }
        }
        return fallbackTranslate(key, params)
      }

      // Optional cwd: project skill roots are only scanned when a cwd is
      // supplied. The sessions service is optional and its shape is defensive.
      function getCwd() {
        try {
          var sessions = ctx.get('sessions')
          if (!sessions || typeof sessions !== 'object') return null
          var snapshot = null
          if (sessions.list && typeof sessions.list.getSnapshot === 'function') snapshot = sessions.list.getSnapshot()
          else if (typeof sessions.getSnapshot === 'function') snapshot = sessions.getSnapshot()
          if (!snapshot || typeof snapshot !== 'object' || !snapshot.byId || typeof snapshot.byId !== 'object') return null
          var byId = snapshot.byId
          var ids = Object.keys(byId)
          var entry = null
          for (var i = 0; i < ids.length; i++) {
            var candidate = byId[ids[i]]
            if (candidate && candidate.retainedBy && (candidate.retainedBy.mainView || 0) > 0) {
              entry = candidate
              break
            }
          }
          if (!entry || typeof entry !== 'object') return null
          if (entry.projectionValues && typeof entry.projectionValues === 'object' && typeof entry.projectionValues.workingDirectory === 'string' && entry.projectionValues.workingDirectory.length > 0) {
            return entry.projectionValues.workingDirectory
          }
          if (entry.workspace && typeof entry.workspace === 'object' && typeof entry.workspace.cwd === 'string' && entry.workspace.cwd.length > 0) {
            return entry.workspace.cwd
          }
          if (typeof entry.cwd === 'string' && entry.cwd.length > 0) return entry.cwd
        } catch (error) {
          return null
        }
        return null
      }

      // One <style> element, owned by the plugin fiber.
      try {
        if (typeof ctx.effect === 'function') ctx.effect(ensureStyles)
        else ensureStyles()
      } catch (error) {
        ensureStyles()
      }

      var Section = makeSectionComponent(translate, getCwd)
      try {
        slots.inject('settings.section', function () {
          try {
            return slots.register(
              merged(
                {
                  name: 'settings.section',
                  id: 'skills',
                  order: 40,
                  label: function () {
                    return translate('section.label')
                  },
                },
                localeOption,
              ),
              Section,
            )
          } catch (error) {
            return undefined
          }
        })
      } catch (error) {
        /* registration is best-effort; a failed reload must not break apply */
      }

      // The same page on My Plugins -> Skills -> Settings: reuse the existing
      // Skills component instead of building a second editor.
      try {
        slots.inject('plugins.bundle.config', function () {
          try {
            return slots.register(
              {
                name: 'plugins.bundle.config',
                key: PACKAGE_NAME,
              },
              function (props) {
                if (props && props.view === 'summary') return h('span', null, translate('summary'))
                return h(Section)
              },
            )
          } catch (error) {
            return undefined
          }
        })
      } catch (error) {
        /* registration is best-effort; a failed reload must not break apply */
      }

      // Version check beside the settings for this locally linked bundle.
      try {
        slots.inject('plugins.bundle.settings', function () {
          try {
            return slots.register(
              {
                name: 'plugins.bundle.settings',
                id: 'skills-studio-version',
                order: 60,
                label: function () {
                  return translate('versionTitle')
                },
              },
              function (props) {
                if (!props || !props.subject || !props.subject.pkg || props.subject.pkg.name !== PACKAGE_NAME) return null
                return h(VersionRail, { t: translate })
              },
            )
          } catch (error) {
            return undefined
          }
        })
      } catch (error) {
        /* registration is best-effort; a failed reload must not break apply */
      }
    }

    exports.name = name
    exports.inject = inject
    exports.apply = apply
    return module.exports
  },
})
