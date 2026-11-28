/**
 * dsh-superagent — browser half.
 *
 * The "超级智能体" entry opens a main panel that is rendered natively inside
 * the host React tree: host primitives (Button, MarkdownText, the host icon set)
 * plus the host's measured geometry, so the panel reads as one of the shell's
 * own spaces. Nothing is framed: the page never carries its own chrome.
 *
 * Data still comes from the loopback console through the node half's
 * same-origin relay (`/superagent/api` → `/api`), so no CORS or token handling
 * lives in the browser.
 *
 * Failure containment is deliberate: this file must never take the host page
 * down. The top level only registers a factory; everything else runs inside
 * `apply`, so a bad relay or a missing slot leaves the entry absent instead of
 * breaking the frame.
 *
 * @module dsh-superagent/client
 */

window.__ModuleLoader__.load({
  id: '@xiangyixie/dsh-superagent',
  factory: require => {
    // The host rejects the whole composition when a client module exposes no
    // `apply`, so publish a valid face first and only then fill it in.
    const exports = { apply() {} }
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const PANEL_ID = 'superagent'
    const PANEL_LABEL = '超级智能体'
    const RAIL_TABS = [
      { id: 'tasks', label: '任务' },
      { id: 'more', label: '更多' },
    ]
    const MORE_ENTRIES = [
      { id: 'artifacts', label: '产物库', icon: 'folder', description: '搜索、筛选和预览全部产物', group: '常用' },
      { id: 'repo-wiki', label: '仓库知识', icon: 'code', description: '模块 ontology、架构知识卡与依赖关系', group: '常用' },
      { id: 'inbox', label: '待办中心', icon: 'checklist', description: '处理需要你决定或回答的事项', group: '常用' },
      { id: 'notifications', label: '通知设置', icon: 'checklist', description: '每日简报、免打扰与通知渠道', group: '高级设置' },
      { id: 'capabilities', label: '能力与连接', icon: 'code', description: 'Skills、MCP 与授权状态', group: '高级设置' },
      { id: 'memory', label: '记忆中心', icon: 'folder', description: '搜索、更正与遗忘可写记忆', group: '高级设置' },
      { id: 'runtime', label: '屏幕与控制', icon: 'panel', description: '截图、人工接管、释放与停止', group: '高级设置' },
      { id: 'cost', label: '费用', icon: 'clock', description: '按币种汇总成本与未定价用量', group: '高级设置' },
      { id: 'profiles', label: '智能体设置', icon: 'spark', description: '查看 Agent 路由并启停档案', group: '高级设置' },
      { id: 'device', label: '设备', icon: 'panel', description: '查看设备状态并创建配对凭据', group: '高级设置' },
      { id: 'shares', label: '分享', icon: 'right', description: '创建、查看并撤销产物的只读分享', group: '高级设置' },
      { id: 'market', label: '市场', icon: 'plus', description: '搜索市场、导入本地 Skill 并查看安装交接', group: '高级设置' },
      { id: 'cloud-worker', label: '云端 Worker', icon: 'code', description: '提交任务、查询 Worker 并完成产物', group: '高级设置' },
    ]
    const CONTEXT_PANELS = new Set(['evidence', 'plan'])
    /** Same-origin relay owned by this plugin's node half. */
    const API = '/superagent/api/console'
    const RETRIES = 8
    const RETRY_MS = 500
    const STYLE_ID = 'dsh-superagent-native-style'

    /**
     * What a receipt button opens. A phase receipt carries phaseId+runId, so it
     * must reach that phase's own execution evidence; a whole-task receipt
     * opens the task. When the run record is gone the click still lands on the
     * owning task and says so, instead of silently doing nothing.
     * @returns {Promise<{opened: 'phase'|'task'|null, phaseId?: string, runId?: string, taskId?: string, fellBack?: boolean}>}
     */
    async function openReceiptTarget({ message, openRun, openTask, notify }) {
      const phaseId = message?.phaseId ?? null
      const runId = message?.runId ?? null
      if (phaseId && runId) {
        let opened = false
        try {
          opened = await openRun(runId)
        } catch {
          opened = false
        }
        if (opened) return { opened: 'phase', phaseId, runId }
      }
      if (message?.taskId) {
        try {
          await openTask(message.taskId)
          if (phaseId) notify('阶段执行记录已失效，已打开所属任务。')
          return { opened: 'task', phaseId, runId, taskId: message.taskId, fellBack: Boolean(phaseId) }
        } catch {
          notify(phaseId ? '阶段记录暂时无法打开。' : '任务记录暂时无法打开。')
          return { opened: null, phaseId, runId, taskId: message.taskId }
        }
      }
      notify('这条回执没有可打开的记录。')
      return { opened: null, phaseId, runId }
    }

    let react = null
    try {
      react = require('react')
    } catch (error) {
      console.error('[dsh-superagent] cannot load react; the sidebar entry stays absent', error)
    }

    // Route A: the host exposes its own component library to plugin clients.
    // Anything missing here degrades to a plain element, never to a second
    // visual language (the metrics below are the host's).
    let ui = null
    try {
      ui = require('@deepseek-ai/dsh-client-ui-primitives')
    } catch (error) {
      ui = null
    }

    const h = react ? react.createElement : null
    const ReactFragment = react?.Fragment ?? Symbol.for('react.fragment')
    // React.memo / React.forwardRef components are objects, not functions.
    // Checking typeof alone silently rejected MarkdownText and Button and made
    // assistant prose fall back to raw text.
    const isComponent = value => typeof value === 'function'
      || (value !== null && typeof value === 'object'
        && (value.$$typeof === Symbol.for('react.memo') || value.$$typeof === Symbol.for('react.forward_ref')))
    const pick = name => (isComponent(ui?.[name]) ? ui[name] : null)
    const Button = pick('Button')
    const MarkdownText = pick('MarkdownText')
    const UserMessageBubble = pick('UserMessageBubble')
    const StateDot = pick('StateDot')
    const Tooltip = pick('Tooltip')
    // Host process rows and surfaces: reasoning/tool rows, activity text, the
    // transient notice, inline fields, option capsules, document previews and
    // the file glyphs all exist in the primitives package, so the panel never
    // draws a near-copy of them.
    const DisclosureRow = pick('DisclosureRow')
    const TextShimmer = pick('TextShimmer')
    const Toast = pick('Toast')
    const Input = pick('Input')
    const Pill = pick('Pill')
    const Tag = pick('Tag')
    const FileTypeIcon = pick('FileTypeIcon')
    const ImageLightbox = pick('ImageLightbox')
    const QuotePreview = pick('QuotePreview')
    const DetailDocument = pick('DetailDocument')
    const CodeBlock = pick('CodeBlock')
    const MISSING_PRIMITIVES = ['Button', 'MarkdownText', 'UserMessageBubble', 'StateDot', 'Tooltip',
      'DisclosureRow', 'TextShimmer', 'Toast', 'Input', 'Pill', 'Tag', 'FileTypeIcon',
      'ImageLightbox', 'QuotePreview', 'DetailDocument', 'CodeBlock']
      .filter(name => !pick(name))
    if (!ui) {
      console.warn('[dsh-superagent] host primitives module is absent; assistant text renders as plain text')
    } else if (MISSING_PRIMITIVES.length > 0) {
      console.warn(`[dsh-superagent] host primitives unavailable: ${MISSING_PRIMITIVES.join(', ')}; those spots fall back to plain rendering`)
    }
    const ICONS = {
      spark: ui?.IconSparkleRegular ?? ui?.IconSparkleMedium,
      send: ui?.IconSendOutlineRegular ?? ui?.IconSendOutlineMedium,
      stop: ui?.IconStopFillRegular ?? ui?.IconStopFillMedium,
      clock: ui?.IconClockOutlineRegular ?? ui?.IconClockOutlineMedium,
      check: ui?.IconCheckOutlineRegular ?? ui?.IconCheckOutlineMedium,
      close: ui?.IconCloseOutlineRegular ?? ui?.IconCloseOutlineMedium,
      folder: ui?.IconFolderCloseRegular ?? ui?.IconFolderCloseMedium,
      panel: ui?.IconPanelRightOutlineRegular ?? ui?.IconPanelLeftOutlineRegular,
      down: ui?.IconChevronDownOutlineRegular ?? ui?.IconChevronDownRegular,
      right: ui?.IconChevronRightOutlineRegular ?? ui?.IconChevronRightRegular,
      back: ui?.IconArrowLeftOutlineRegular ?? ui?.IconChevronLeftOutlineRegular,
      // The host's own glyphs for the three process rows the panel shows.
      think: ui?.IconThinkOutlineRegular ?? ui?.IconThinkOutlineMedium,
      code: ui?.IconCodeOutlineRegular ?? ui?.IconCodeOutlineMedium,
      question: ui?.IconQuestionOutlineRegular ?? ui?.IconQuestionOutlineMedium,
      attach: ui?.IconPaperclipOutlineRegular ?? ui?.IconPaperclipOutlineMedium,
      checklist: ui?.IconChecklistOutlineRegular ?? ui?.IconChecklistOutlineMedium,
      plus: ui?.IconPlusOutlineRegular ?? ui?.IconPlusOutlineMedium,
      mic: ui?.IconMicrophoneOutlineRegular ?? ui?.IconMicrophoneOutlineMedium
        ?? ui?.IconVoiceOutlineRegular ?? ui?.IconVoiceOutlineMedium,
      share: ui?.IconShareOutlineRegular ?? ui?.IconShareOutlineMedium,
      device: ui?.IconDeviceOutlineRegular ?? ui?.IconDeviceOutlineMedium,
    }
    // MarkdownText reads `labels.code` on every fenced block, so the host
    // component is only safe with this shape filled in.
    const MARKDOWN_LABELS = {
      code: {
        copyLabel: '复制',
        copiedLabel: '已复制',
        toolbarLabels: {
          codeLabel: '代码',
          wrapLabel: '换行',
          unwrapLabel: '取消换行',
        },
      },
      footnotes: '脚注',
    }
    /** DetailDocument chrome; same markdown labels as assistant prose. */
    const DETAIL_LABELS = {
      title: '产物内容',
      loading: '正在读取产物…',
      retry: '重试',
      markdown: MARKDOWN_LABELS,
    }
    /**
     * Host tooltip when it exists; the native `title` only survives as the
     * fallback for a host that ships no primitives at all.
     */
    function tipped(label, node, side = 'bottom', key) {
      if (Tooltip) return h(Tooltip, { key, label, side }, node)
      return react.cloneElement(node, { key, title: label })
    }

    const MARKDOWN_FALLBACKS = new Set()
    function noteMarkdownFallback(id, reason) {
      if (MARKDOWN_FALLBACKS.has(id)) return
      MARKDOWN_FALLBACKS.add(id)
      console.error(`[dsh-superagent] assistant message ${id} fell back to plain text: ${reason}`)
    }

    // A throw inside MarkdownText must be visible, not silently swallowed by
    // React. This logs once and keeps the prose on screen as plain text.
    const MarkdownBoundary = react && typeof react.Component === 'function'
      ? class MarkdownBoundary extends react.Component {
        constructor(props) {
          super(props)
          this.state = { failed: false }
        }
        static getDerivedStateFromError() {
          return { failed: true }
        }
        componentDidCatch(error) {
          noteMarkdownFallback(this.props.messageId, error?.message ?? String(error))
        }
        render() {
          return this.state.failed
            ? h('div', { className: 'dsa-md-plain' }, this.props.text)
            : this.props.children
        }
      }
      : null

    const CSS = `
.dsa-root{--dsa-col:var(--dsh-chat-content-width,740px);--dsa-side:24px;position:relative;display:flex;flex-direction:column;height:100%;min-width:0;container:dsa-shell / inline-size;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family);font-size:14px;line-height:22px}
.dsa-header{position:relative;z-index:12;display:flex;align-items:center;justify-content:flex-end;gap:8px;flex:none;min-height:40px;padding:0 12px}
.dsa-header-actions{display:flex;align-items:center;gap:4px;min-width:0;margin-left:auto}
.dsa-root:has(.dsa-body[data-rail=open])::after{content:'';position:absolute;top:0;right:clamp(340px,34%,416px);bottom:0;z-index:11;border-left:.5px solid var(--dsw-alias-border-l3);pointer-events:none}
.dsa-header-action{position:relative;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0;border:0;border-radius:var(--dsw-radius-sm);background:none;color:var(--dsw-alias-label-secondary);font:inherit;cursor:pointer}
.dsa-header-action:hover,.dsa-header-action[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover)}
.dsa-header-action svg{width:16px;height:16px;flex:none}
.dsa-count{min-width:14px;padding:0 4px;border-radius:999px;background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-label-primary-bluish);font-size:11px;line-height:16px;text-align:center}
.dsa-header-action .dsa-count{position:absolute;top:-2px;right:-3px}
.dsa-iconbtn{position:relative;display:inline-flex;flex:none;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}
.dsa-iconbtn svg{width:15px;height:15px}
.dsa-iconbtn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsa-iconbtn:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary);outline-offset:-2px}
.dsa-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.dsa-body{position:relative;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);flex:1;min-height:0;overflow:hidden;container-type:size}
.dsa-body[data-rail=open]{grid-template-columns:minmax(0,1fr) clamp(340px,34%,416px)}
.dsa-main{grid-column:1;grid-row:1;position:relative;display:flex;flex-direction:column;min-width:0;min-height:0}
.dsa-approval-risk{display:grid;gap:6px;margin:7px 0;font-size:12px;line-height:18px}
.dsa-approval-risk > div{display:grid;grid-template-columns:32px minmax(0,1fr);gap:7px}
.dsa-approval-risk strong{color:var(--dsw-alias-label-tertiary);font-weight:500}
.dsa-approval-details{margin:7px 0;color:var(--dsw-alias-label-secondary);font-size:12px}
.dsa-approval-details summary{cursor:pointer}
.dsa-approval-details dl{display:grid;gap:5px;margin:7px 0 0}
.dsa-approval-details dl > div{display:grid;grid-template-columns:32px minmax(0,1fr);gap:7px}
.dsa-approval-details dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.dsa-message-status{display:grid;gap:3px;margin-top:7px;font-size:12px;line-height:18px}
.dsa-message-status > div{display:flex;gap:7px;min-width:0}
.dsa-message-status strong{flex:none;color:var(--dsw-alias-label-tertiary);font-weight:500}
.dsa-message-status span{min-width:0;overflow-wrap:anywhere}
.dsa-message-status [data-kind=blockers] strong{color:var(--dsw-alias-state-error-primary)}
.dsa-workspace-suggestion{width:min(100%,var(--dsa-col));box-sizing:border-box;margin:0 auto 10px;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-card,var(--dsw-alias-bg-base))}
.dsa-workspace-suggestion-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.dsa-workspace-suggestion-head strong{min-width:0;overflow-wrap:anywhere;font-size:13px;font-weight:500}
.dsa-workspace-suggestion p{margin:4px 0 7px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.dsa-workspace-suggestion-actions{display:flex;gap:7px}
.dsa-more-section > summary{cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.dsa-more-section[open] > summary{margin-bottom:8px}
.dsa-main[data-empty=true]{justify-content:safe center;overflow:auto}
.dsa-main[data-empty=true] > .dsa-scroll{display:none}
.dsa-project-nav{min-width:0;overflow:auto}
.dsa-project-nav .dsa-rowitem[data-current=true]{background:var(--dsw-alias-interactive-bg-hover)}
.dsa-project-head{display:flex;align-items:center;justify-content:space-between;padding:10px 8px 4px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dsa-picker-actions{display:flex;flex-wrap:wrap;gap:4px;padding:6px 2px 2px;border-top:.5px solid var(--dsw-alias-border-l3)}
.dsa-project-add{display:grid;gap:4px;padding:5px 2px}
.dsa-project-add input{min-width:0;width:100%;box-sizing:border-box}
.dsa-project-add > span{display:block;box-sizing:border-box;width:100%;min-width:0}
.dsa-msg .dsa-reply{opacity:0;display:block;margin:2px 0 0 auto}
.dsa-msg:hover .dsa-reply,.dsa-reply:focus-visible{opacity:1}
.dsa-quote{display:flex;gap:6px;align-items:center;margin:0 10px;padding:4px 7px;border-left:2px solid var(--dsw-alias-border-l3);font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsa-quote span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsa-workbench{grid-column:2;grid-row:1;min-width:0;overflow:hidden;display:flex;flex-direction:column;box-sizing:border-box;background:var(--dsw-alias-bg-base);container:dsa-rail / inline-size}
.dsa-workbench-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));flex:none;gap:2px;padding:0 8px;border-bottom:.5px solid var(--dsw-alias-border-l3)}
.dsa-workbench-tab{min-width:0;height:34px;padding:0 2px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;cursor:pointer}
.dsa-workbench-tab:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsa-workbench-tab[aria-selected=true]{border-bottom-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary)}
.dsa-workbench-tab:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary);outline-offset:-2px}
.dsa-rail-detail-head{display:flex;align-items:center;gap:8px;flex:none;min-height:42px;padding:0 8px 0 12px;border-bottom:.5px solid var(--dsw-alias-border-l3)}
.dsa-rail-detail-head h2{flex:1;min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:inherit;font-size:13px;font-weight:500}
.dsa-rail-scrim{display:none}
.dsa-workbench-scroll{flex:1;min-width:0;min-height:0;overflow-y:auto;padding:10px 12px 16px}
.dsa-workbench > [role=tabpanel]{display:flex;flex:1;min-width:0;min-height:0;flex-direction:column}
.dsa-workbench > [role=tabpanel][hidden]{display:none}
.dsa-workbench-section{padding:8px 0}
.dsa-workbench-section+.dsa-workbench-section{border-top:.5px solid var(--dsw-alias-border-l3)}
.dsa-workbench-section h3{margin:0 8px 4px;font-size:12px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-tertiary)}
.dsa-workbench-empty{padding:4px 8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dsa-detail-skeleton{display:grid;gap:10px;padding:16px}
.dsa-detail-skeleton span{display:block;height:12px;border-radius:6px;background:color-mix(in srgb,var(--dsw-alias-label-tertiary) 18%,transparent)}
.dsa-detail-skeleton span:nth-child(1){width:62%;height:18px}
.dsa-detail-skeleton span:nth-child(3){width:78%}
.dsa-detail-skeleton span:nth-child(4){width:54%}
.dsa-overview{display:grid;align-content:start;gap:12px}
.dsa-overview-current{display:grid;gap:10px;min-width:0}
.dsa-overview-status{padding:4px 2px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.dsa-overview-section{display:grid;align-content:start;gap:6px;min-width:0}
.dsa-overview-section h3{margin:0;font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary)}
.dsa-overview-meta{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dsa-overview-list{display:grid;align-content:start;gap:0;min-width:0}
.dsa-inbox-summary{display:grid;grid-template-columns:32px minmax(0,1fr) 16px;align-items:center;gap:10px;width:100%;min-width:0;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-card-fill);color:inherit;font:inherit;text-align:left;cursor:pointer}
.dsa-inbox-summary:hover{background:var(--dsw-alias-card-fill-hover,var(--dsw-alias-interactive-bg-hover))}
.dsa-inbox-summary:focus-visible,.dsa-overview-task:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.dsa-inbox-summary-icon{display:grid;place-items:center;width:32px;height:32px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-card-tile-fill,var(--dsw-specific-selector));color:var(--dsw-alias-link)}
.dsa-inbox-summary-copy{display:grid;gap:2px;min-width:0}
.dsa-inbox-summary-copy strong{font-size:13px;line-height:20px;font-weight:500}
.dsa-inbox-summary-copy span{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.dsa-overview-task{display:grid;grid-template-columns:minmax(0,1fr) 16px;grid-template-areas:"title icon" "meta icon";gap:3px 8px;box-sizing:border-box;width:100%;min-width:0;padding:10px 2px;border:0;border-bottom:.5px solid var(--dsw-alias-border-l3);border-radius:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.dsa-overview-task:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsa-overview-task-title{grid-area:title;display:-webkit-box;min-width:0;overflow:hidden;-webkit-box-orient:vertical;-webkit-line-clamp:2;font-size:13px;line-height:20px;font-weight:500;overflow-wrap:anywhere}
.dsa-overview-task-meta{grid-area:meta;display:flex;align-items:center;gap:10px;min-width:0;overflow:hidden;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;white-space:nowrap}
.dsa-overview-task-meta > span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsa-overview-task-meta .dsa-status{flex:none}
.dsa-overview-task > svg{grid-area:icon;justify-self:end;align-self:center;flex:none}
.dsa-overview-error{display:grid;gap:4px;color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}
.dsa-artifact-tools{display:grid;gap:8px;margin-bottom:10px}
.dsa-artifact-filters{display:flex;flex-wrap:wrap;gap:6px}
.dsa-artifact-filters select{flex:1;min-width:96px;max-width:100%}
.dsa-artifact-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
.dsa-artifact-list{grid-template-columns:minmax(0,1fr)!important}
.dsa-artifact-list .dsa-artifact-card{grid-template-columns:minmax(0,1fr);gap:2px;padding:7px 8px;border-radius:var(--dsw-radius-md)}
.dsa-artifact-list .dsa-artifact-goal{display:none}
.dsa-artifact-list .dsa-artifact-title{font-size:12px;line-height:18px}
.dsa-artifact-list .dsa-artifact-title .dsa-file-icon{width:20px;height:20px}
.dsa-artifact-list .dsa-artifact-meta{font-size:10px;line-height:15px}
.dsa-artifact-card{display:grid;gap:7px;width:100%;min-width:0;padding:10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-card-fill);color:inherit;font:inherit;text-align:left;cursor:pointer}
.dsa-artifact-card:hover{background:var(--dsw-alias-card-fill-hover,var(--dsw-alias-interactive-bg-hover))}
.dsa-artifact-card:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.dsa-artifact-title{display:flex;align-items:flex-start;gap:7px;min-width:0;font-size:13px;line-height:20px;font-weight:500;overflow-wrap:anywhere}
.dsa-artifact-title .dsa-file-icon{width:26px;height:26px}
.dsa-artifact-title span:last-child{flex:1;min-width:0}
.dsa-artifact-goal{display:-webkit-box;overflow:hidden;-webkit-box-orient:vertical;-webkit-line-clamp:2;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.dsa-artifact-meta{display:flex;flex-wrap:wrap;gap:4px 8px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;overflow-wrap:anywhere}
.dsa-artifact-error,.dsa-automation-error{padding:8px 10px;color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}
.dsa-automation-list{display:grid;gap:8px}
.dsa-automation-record{display:grid;gap:5px;width:100%;min-width:0;padding:10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-card-fill);color:inherit;font:inherit;text-align:left}
button.dsa-automation-record{cursor:pointer}
button.dsa-automation-record:hover{background:var(--dsw-alias-card-fill-hover,var(--dsw-alias-interactive-bg-hover))}
.dsa-automation-record strong{min-width:0;font-size:13px;line-height:20px;font-weight:500;overflow-wrap:anywhere}
.dsa-automation-record .dsa-artifact-meta{margin-top:2px}
.dsa-workbench > .dsa-scroll{padding-inline:14px}
.dsa-workbench .dsa-goal-phase{align-items:flex-start}
@container dsa-shell (min-width:821px){
  .dsa-root:has(.dsa-body[data-rail=open]) .dsa-header{min-height:0;height:0}
  .dsa-root:has(.dsa-body[data-rail=open]) .dsa-header-action{position:absolute;top:4px;right:12px}
  .dsa-root:has(.dsa-body[data-rail=open]) .dsa-workbench{position:absolute;top:0;right:0;bottom:0;width:clamp(340px,34cqi,416px);z-index:10}
  .dsa-root:has(.dsa-body[data-rail=open]) .dsa-workbench-tabs{padding-right:52px}
}
@container dsa-shell (max-width:820px){
  .dsa-body[data-rail=open]{grid-template-columns:minmax(0,1fr)}
  .dsa-root:has(.dsa-body[data-rail=open])::after{top:40px;right:auto;left:calc(100% - min(400px,100%))}
  .dsa-workbench{position:absolute;grid-column:1/-1;inset:0 0 0 auto;width:min(400px,100%);z-index:10;box-shadow:var(--dsw-elevation-panel)}
  .dsa-rail-scrim{display:block;position:absolute;inset:0;z-index:9;border:0;background:color-mix(in srgb,#000 25%,transparent);cursor:pointer}
}
@container dsa-shell (max-width:480px){
  .dsa-root:has(.dsa-body[data-rail=open])::after{left:calc(100% - min(375px,100%))}
  .dsa-header{padding-inline:8px}
  .dsa-header-action{width:32px;padding:0}
  .dsa-scroll,.dsa-composer{padding-inline:12px}
  .dsa-composer{--dsa-side:12px}
  .dsa-workbench{width:min(375px,100%)}
  .dsa-dispatch-strip > [role=listitem]{flex-basis:82%}
  .dsa-project-nav{max-height:min(70vh,470px)}
}
.dsa-scroll{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;margin-right:2px;padding:0 32px;scrollbar-gutter:stable}
.dsa-scroll::-webkit-scrollbar{width:10px}
.dsa-scroll::-webkit-scrollbar-thumb{border-radius:5px;background:var(--dsw-alias-scrollbar-bg-l1)}
.dsa-flow{width:min(100%,var(--dsa-col));margin:0 auto;padding:16px 0 8px;box-sizing:border-box}
.dsa-compose-area{padding-bottom:12px}
.dsa-empty-title{width:min(100%,calc(var(--dsa-col) + 32px));box-sizing:border-box;margin:0 auto 12px;padding:0 var(--dsa-side);color:var(--dsw-alias-label-primary);font-size:20px;line-height:28px;font-weight:500;text-align:center}
.dsa-main[data-empty=true] .dsa-compose-area{padding:24px 0 clamp(24px,16vh,140px)}
.dsa-chat-unavailable{max-width:var(--dsa-col);margin:0 auto;padding:4px var(--dsa-side);color:var(--dsw-alias-label-secondary)}
/* Composer card: InputBar.module.css:54-86 (radius panel, elevation-soft
   hairline, 8px top pad, 12px stack gap) and :273-289/335-417 (toolbar row,
   28px attach circle, 34px send circle). */
.dsa-composer{position:relative;flex:none;padding:4px var(--dsa-side) 4px;background:var(--dsw-alias-bg-base)}
.dsa-composer.dragover .dsa-card{outline:2px dashed var(--dsw-alias-state-business-primary);outline-offset:2px}
.dsa-composer.dragover .dsa-composer-hint{color:var(--dsw-alias-state-business-primary)}
.dsa-card{display:flex;flex-direction:column;gap:12px;box-sizing:border-box;width:100%;max-width:var(--dsh-composer-card-max-width,calc(var(--dsa-col) + 32px));margin:0 auto;padding-top:8px;border:0;--dsw-elevation-stroke-color:var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-panel);background:var(--dsw-specific-input-major);box-shadow:var(--dsw-elevation-soft)}
.dsa-input{box-sizing:border-box;width:100%;min-height:36px;max-height:min(var(--dsh-composer-text-max-height,336px),max(36px,calc(100cqb - 126px)));padding:4px 8px 0 14px;border:0;outline:none;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:var(--dsh-content-font-size,14px);line-height:calc(24px + var(--dsh-content-font-delta,0px));caret-color:var(--dsw-alias-state-business-primary);resize:none;overflow-y:auto}
.dsa-input::placeholder{color:var(--dsw-alias-label-caption)}
.dsa-composer .dsa-input:focus-visible{outline:none}
.dsa-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 8px 6px;min-width:0}
.dsa-trailing{display:flex;align-items:center;min-width:0;gap:12px}
.dsa-trailing{margin-left:auto;flex:none}
.dsa-goal-phase{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 0}
.dsa-goal-actions{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.dsa-goal-actions > button{height:auto;min-height:28px;min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere}
.dsa-goal-actions > button > span{min-width:0;white-space:normal;overflow-wrap:anywhere}
.dsa-project-chip{display:flex;align-items:center;gap:5px;min-height:28px;max-width:clamp(90px,30cqi,220px);padding:0 8px;border:0;border-radius:var(--dsw-radius-md);background:var(--dsw-specific-selector);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.dsa-project-chip svg{flex:none}
.dsa-compose-tools{display:flex;align-items:center;gap:6px;min-width:0}
.dsa-compose-menu{position:absolute;left:var(--dsa-side);bottom:calc(100% + 4px);z-index:35;display:grid;gap:2px;width:min(240px,calc(100% - 2 * var(--dsa-side)));max-width:100%;box-sizing:border-box;max-height:min(55vh,320px);overflow:auto;overscroll-behavior:contain;padding:6px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-elevated,var(--dsw-alias-bg-base)));box-shadow:var(--dsw-elevation-panel)}
.dsa-compose-menu-item{display:flex;align-items:center;gap:9px;width:100%;min-width:0;min-height:36px;padding:6px 8px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;text-align:left;cursor:pointer}
.dsa-compose-menu-item:hover:not(:disabled),.dsa-compose-menu-item[aria-pressed=true]{background:var(--dsw-alias-interactive-bg-hover)}
.dsa-compose-menu-item:disabled{opacity:.5;cursor:default}
.dsa-compose-menu-item svg{width:16px;height:16px;flex:none;color:var(--dsw-alias-label-secondary)}
.dsa-task-list,.dsa-task-stages,.dsa-file-list,.dsa-instruction,.dsa-project-add{grid-template-columns:minmax(0,1fr)}
.dsa-task-list{display:grid;align-content:start;gap:4px}
.dsa-task-list[hidden]{display:none}
.dsa-task-search{width:100%;margin-bottom:6px}
.dsa-task-label{flex:1;min-width:0}
.dsa-task-label > span{display:-webkit-box;min-width:0;overflow:hidden;-webkit-box-orient:vertical;-webkit-line-clamp:2;white-space:normal;overflow-wrap:anywhere}
.dsa-task-label > .dsa-hint{margin-top:2px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.dsa-task-row{height:auto;min-height:42px;padding-block:6px}
.dsa-task-row[data-current=true]{background:var(--dsw-alias-interactive-bg-hover)}
.dsa-task-row .dsa-rowtime{font-size:11px}
.dsa-status{display:inline-flex;flex:none;align-items:center;gap:5px;color:var(--dsw-alias-label-secondary);font-size:12px;white-space:nowrap}
.dsa-task-stages{display:grid;gap:0;margin:4px 8px 10px 16px;padding-left:12px;border-left:.5px solid var(--dsw-alias-border-l2)}
.dsa-phase-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:start;padding:8px 0;border-bottom:.5px solid var(--dsw-alias-border-l3)}
.dsa-phase-row:last-child{border-bottom:0}
.dsa-phase-content{display:grid;gap:3px;min-width:0}
.dsa-phase-title{display:flex;align-items:center;gap:6px;width:100%;min-width:0;padding:0;border:0;background:transparent;color:inherit;font:inherit;font-size:13px;line-height:20px;font-weight:500;text-align:left;cursor:pointer}
.dsa-phase-title span{min-width:0;overflow-wrap:anywhere}
.dsa-phase-title svg{flex:none}
.dsa-phase-meta{display:flex;flex-wrap:wrap;align-items:center;gap:3px 10px;min-width:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.dsa-phase-reason{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsa-phase-reason[open]{white-space:normal;overflow:visible}
.dsa-phase-reason summary{cursor:pointer;overflow:hidden;text-overflow:ellipsis;list-style:none}
.dsa-phase-reason summary::before{content:'▸ ';color:var(--dsw-alias-label-tertiary)}
.dsa-phase-reason[open] summary::before{content:'▾ '}
.dsa-phase-reason > div{margin-top:4px;padding:6px 8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover);white-space:pre-wrap;overflow-wrap:anywhere}
.dsa-phase-artifact{justify-self:start;padding:0;font-size:12px;line-height:18px}
.dsa-goal-more summary{cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;list-style:none}
.dsa-goal-more summary::before{content:'▸ '}
.dsa-goal-more[open] summary::before{content:'▾ '}
.dsa-goal-more-actions{display:flex;flex-wrap:wrap;gap:4px 10px;padding-top:4px}
.dsa-task-stage{width:100%;justify-content:flex-start;padding-inline:4px}
.dsa-task-stage > span:first-child,.dsa-goal-phase > span:first-child{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsa-task-links{margin:0 8px 4px}
.dsa-record-actions{padding:0 4px 2px}
.dsa-record-hint{padding:0 4px 4px}
.dsa-composer-hint{padding:0 14px 4px}
.dsa-run-actions{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px}
.dsa-run-actions .dsa-stop-task{color:var(--dsw-alias-state-error-primary)}
.dsa-run-detail{display:flex;flex-direction:column;gap:14px;padding:14px 16px 20px}
.dsa-run-detail-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.dsa-run-detail-title{min-width:0}
.dsa-run-detail-meta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin-top:4px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.dsa-run-detail-head h2{margin:0;font-size:16px;line-height:24px;font-weight:500;overflow-wrap:anywhere;display:-webkit-box;overflow:hidden;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.dsa-inline-link{color:var(--dsw-alias-link,var(--dsw-alias-state-business-primary));text-decoration:underline;text-underline-offset:2px}
.dsa-run-primary-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsa-run-section{display:grid;gap:6px;min-width:0}
.dsa-run-section h3{margin:0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;font-weight:500}
.dsa-run-summary p{margin:0;color:var(--dsw-alias-label-primary);font-size:14px;line-height:22px;white-space:pre-wrap;overflow-wrap:anywhere}
.dsa-run-action-list{display:grid;gap:4px;margin:0;padding-left:18px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px}
.dsa-run-action-list li{overflow-wrap:anywhere}
.dsa-run-technical{padding-top:10px;border-top:.5px solid var(--dsw-alias-border-l3)}
.dsa-run-technical > summary{cursor:pointer;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;list-style:none}
.dsa-run-technical > summary::before{content:'▸ '; }
.dsa-run-technical[open] > summary::before{content:'▾ '; }
.dsa-run-technical-body{display:grid;gap:12px;padding-top:10px}
.dsa-run-technical-body h4{margin:0 0 4px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;font-weight:500}
.dsa-run-technical-meta{display:flex;gap:8px;flex-wrap:wrap;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.dsa-run-technical-actions{display:flex;gap:8px;flex-wrap:wrap}
.dsa-run-raw,.dsa-run-report pre{max-height:280px;overflow:auto;margin:0;padding:8px 10px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font:11px/1.6 var(--dsw-font-mono,monospace);white-space:pre-wrap;overflow-wrap:anywhere}
.dsa-run-report{max-height:320px;overflow:auto;padding:8px 10px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-base)}
.dsa-workbench-section > summary{cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:13px}
.dsa-task-receipt,.dsa-file-card{display:flex;align-items:center;box-sizing:border-box;min-width:0;max-width:100%;gap:10px;padding:8px 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-base));color:inherit;font:inherit;text-align:left;cursor:pointer}
.dsa-task-receipt:hover,.dsa-file-card:hover{background:var(--dsw-alias-card-fill-hover,var(--dsw-alias-interactive-bg-hover))}
.dsa-task-receipt{width:min(100%,460px);margin:0 0 6px}
.dsa-task-receipt-card{display:block;padding:0;cursor:default}
.dsa-task-receipt-main{display:flex;align-items:center;box-sizing:border-box;width:100%;min-width:0;gap:10px;padding:10px 12px;border:0;border-radius:var(--dsw-radius-lg);background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.dsa-task-receipt-main:hover{background:var(--dsw-alias-card-fill-hover,var(--dsw-alias-interactive-bg-hover))}
.dsa-receipt-copy{display:grid;flex:1;min-width:0;gap:4px}
.dsa-receipt-heading{display:flex;align-items:center;gap:8px;min-width:0}
.dsa-receipt-heading strong{flex:1;min-width:0;display:-webkit-box;overflow:hidden;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere;font-size:13px;line-height:20px;font-weight:500}
.dsa-receipt-badge{flex:none;padding:1px 7px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:10px;line-height:16px}
.dsa-receipt-targets{border-top:.5px solid var(--dsw-alias-border-l3);padding:6px 12px 8px}
.dsa-receipt-targets summary{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:18px;cursor:pointer}
.dsa-receipt-targets > div{display:grid;gap:4px;margin-top:4px}
.dsa-receipt-targets button{text-align:left;overflow-wrap:anywhere}
.dsa-dispatch-strip{display:flex;flex-wrap:wrap;gap:8px;max-width:100%;margin:0 0 6px;padding-bottom:4px;overflow:visible;scroll-snap-type:none}
.dsa-dispatch-strip::-webkit-scrollbar{display:none}
.dsa-dispatch-strip > [role=listitem]{flex:0 1 236px;min-width:0}
.dsa-dispatch-card{display:grid;grid-template-columns:34px minmax(0,1fr) 14px;gap:10px;align-items:center;width:100%;min-width:0;padding:11px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-card-fill);color:inherit;font:inherit;text-align:left;cursor:pointer}
.dsa-dispatch-card:hover{background:var(--dsw-alias-card-fill-hover,var(--dsw-alias-interactive-bg-hover))}
.dsa-dispatch-card:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.dsa-dispatch-orb{width:34px;height:34px;border-radius:50%;background:radial-gradient(circle at 32% 28%,var(--dsw-alias-state-business-tertiary),var(--dsw-alias-state-business-primary) 58%,var(--dsw-alias-link))}
.dsa-dispatch-copy{display:grid;gap:3px;min-width:0}
.dsa-dispatch-title{display:flex;align-items:center;gap:6px;min-width:0}
.dsa-dispatch-title strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:20px;font-weight:500}
.dsa-dispatch-badge{flex:none;padding:0 5px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:10px;line-height:16px}
.dsa-dispatch-meta{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.dsa-dispatch-card[data-status=running] .dsa-dispatch-meta,.dsa-dispatch-card[data-status=planning] .dsa-dispatch-meta,.dsa-dispatch-card[data-status=verifying] .dsa-dispatch-meta{color:var(--dsw-alias-state-business-primary)}
.dsa-dispatch-card[data-status=completed] .dsa-dispatch-meta,.dsa-dispatch-card[data-status=succeeded] .dsa-dispatch-meta{color:var(--dsw-alias-state-success-primary)}
.dsa-dispatch-card[data-status=failed] .dsa-dispatch-meta{color:var(--dsw-alias-state-error-primary)}
.dsa-task-receipt-card:has([data-receipt=accepted]) .dsa-receipt-badge{background:var(--dsw-alias-state-success-tertiary,var(--dsw-alias-interactive-bg-hover));color:var(--dsw-alias-state-success-primary)}
.dsa-task-receipt-card:has([data-receipt=accepted]) .dsa-receipt-badge{background:var(--dsw-alias-state-success-tertiary,var(--dsw-alias-interactive-bg-hover));color:var(--dsw-alias-state-success-primary)}
.dsa-task-receipt-card:has([data-receipt=action-required]) .dsa-receipt-badge{background:var(--dsw-alias-state-warning-tertiary,var(--dsw-alias-interactive-bg-hover));color:var(--dsw-alias-state-warn-primary)}
.dsa-receipt-text{display:-webkit-box;overflow:hidden;-webkit-box-orient:vertical;-webkit-line-clamp:3;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;white-space:pre-wrap;overflow-wrap:anywhere}
.dsa-receipt-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.dsa-card:focus-within{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.dsa-task-receipt-main:focus-visible,.dsa-header-action:focus-visible,.dsa-project-chip:focus-visible,.dsa-add:focus-visible,.dsa-send:focus-visible,.dsa-linkbtn:focus-visible,.dsa-workbench-tab:focus-visible,.dsa-compose-menu-item:focus-visible,.dsa-rowitem:focus-visible,.dsa-file-card:focus-visible,.dsa-automation-record:focus-visible,.dsa-more-card:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.dsa-receipt-icon,.dsa-file-icon{display:grid;place-items:center;flex:none;width:32px;height:32px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-card-tile-fill,var(--dsw-specific-selector));color:var(--dsw-alias-link)}
.dsa-file-card{width:100%;min-height:32px;padding:4px 0;border:0;border-radius:0;background:transparent;color:var(--dsw-alias-link);font-size:12px;line-height:18px}
.dsa-file-card:hover{background:transparent;color:var(--dsw-alias-state-business-primary)}
.dsa-file-card .dsa-file-icon{width:20px;height:20px;background:transparent}
.dsa-file-name{display:-webkit-box;flex:1;min-width:0;overflow:hidden;-webkit-box-orient:vertical;-webkit-line-clamp:2;font-size:13px;line-height:20px;overflow-wrap:anywhere}
.dsa-file-list{display:grid;gap:6px;margin:4px 0}
.dsa-inbox-actions{display:flex;justify-content:flex-end;margin-bottom:8px}
.dsa-inbox-project{margin:8px 0 4px;padding-inline:4px;font-size:12px;font-weight:500;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}
.dsa-inbox-meta{display:flex;align-items:center;gap:6px;margin-bottom:6px;color:var(--dsw-alias-label-secondary);font-size:12px;overflow-wrap:anywhere}
.dsa-inbox-unread{width:6px;height:6px;flex:none;border-radius:50%;background:var(--dsw-alias-state-business-primary)}
.dsa-instruction{display:grid;gap:6px}
.dsa-add{display:grid;place-items:center;flex:none;width:28px;height:28px;border:0;border-radius:999px;background:var(--dsw-specific-selector);color:var(--dsw-alias-label-primary);cursor:pointer}
.dsa-add:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-solid)}
.dsa-add[aria-pressed=true]{background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-label-primary-bluish)}
.dsa-add:disabled{opacity:.5;cursor:default}
.dsa-add svg{width:16px;height:16px}
.dsa-send{display:grid;place-items:center;flex:none;width:34px;height:34px;border:0;border-radius:999px;background:var(--dsw-alias-button-info-fill);color:var(--dsw-alias-label-on-color);cursor:pointer;transform:translateY(-2px);transition:background-color 100ms ease}
.dsa-send:hover:not(:disabled){background:var(--dsw-alias-button-info-hover)}
.dsa-send:disabled{opacity:.4;cursor:default}
.dsa-send svg{width:15px;height:15px}
.dsa-send[data-mode=stop] svg{width:10px;height:10px;border-radius:2px}
.dsa-spin{width:14px;height:14px;border-radius:50%;border:2px solid color-mix(in srgb,currentColor 30%,transparent);border-top-color:currentColor;animation:dsa-spin .8s linear infinite}
@keyframes dsa-spin{to{transform:rotate(360deg)}}
.dsa-msg{padding:0}
/* User row: 70.2% of the content column, capped at 82% (MessageItem.module.css:20);
   the bubble itself is the host UserMessageBubble — this width is its owner's. */
.dsa-user{display:flex;flex-direction:column;align-items:flex-end;gap:8px;margin-bottom:8px}
.dsa-user > *{max-width:min(calc(var(--dsa-col) * .702),82%)}
.dsa-bubble{box-sizing:border-box;max-width:min(calc(var(--dsa-col) * .702),82%);padding:10px 16px;border-radius:var(--dsw-radius-xl);background:var(--dsw-specific-bubble);color:var(--dsw-alias-label-primary);font-size:var(--dsh-content-font-size,14px);line-height:calc(22px + var(--dsh-content-font-delta,0px));white-space:pre-wrap;word-break:break-word}
.dsa-bubble[data-pending=true]{opacity:.6}
.dsa-read-receipt{margin-top:-4px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.dsa-assistant{display:flex;flex-direction:column;align-items:flex-start;gap:8px;margin-bottom:8px;font-size:var(--dsh-content-font-size,14px);line-height:calc(24px + var(--dsh-content-font-delta,0px));overflow-wrap:anywhere}
.dsa-assistant-bubble{box-sizing:border-box;width:fit-content;max-width:min(calc(var(--dsa-col) * .82),82%);padding:10px 14px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-card-fill);color:var(--dsw-alias-label-primary);font-size:var(--dsh-content-font-size,14px);line-height:calc(22px + var(--dsh-content-font-delta,0px));overflow-wrap:anywhere}
.dsa-md-plain{white-space:pre-wrap;overflow-wrap:anywhere}
.dsa-md-content{display:grid;gap:8px;min-width:0}
.dsa-md-content > :last-child{margin-bottom:0}
.dsa-md-paragraph{margin:0;white-space:normal;overflow-wrap:anywhere}
.dsa-md-heading{margin:2px 0 0;font-size:14px;line-height:22px;font-weight:600;overflow-wrap:anywhere}
.dsa-md-list{display:grid;gap:3px;margin:0;padding-left:20px;overflow-wrap:anywhere}
.dsa-md-quote{margin:0;padding-left:10px;border-left:2px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
.dsa-md-link{color:var(--dsw-alias-link,var(--dsw-alias-state-business-primary));text-decoration:underline;text-underline-offset:2px}
.dsa-md-inline-code{padding:1px 4px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);font-family:var(--dsw-font-mono,monospace);font-size:.92em}
.dsa-md-code-block{min-width:0;overflow:hidden;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-base)}
.dsa-md-code-block pre{max-height:280px;overflow:auto;margin:0;padding:8px 10px;font:12px/1.6 var(--dsw-font-mono,monospace);white-space:pre-wrap;overflow-wrap:anywhere}
/* Process rows are the host DisclosureRow (24px header, tertiary ink); the
   nested body keeps the host's 22px indent (MessageItem.module.css:233). */
.dsa-proc{display:flex;flex-direction:column;gap:2px;margin:-4px 0 0}
.dsa-proc-body{margin:2px 0 6px;padding:0 0 0 calc(22px + var(--dsh-content-font-delta,0px));font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere}
.dsa-proc-code{margin:0 0 6px;padding-left:calc(22px + var(--dsh-content-font-delta,0px))}
.dsa-process-details{max-width:min(100%,520px);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.dsa-process-details summary{width:fit-content;cursor:pointer;list-style:none;color:var(--dsw-alias-label-tertiary)}
.dsa-process-details summary::before{content:'▸ '}
.dsa-process-details[open] summary::before{content:'▾ '}
.dsa-process-body{display:grid;gap:6px;margin-top:6px;padding:8px 10px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover)}
.dsa-typing{display:inline-flex;align-items:center;gap:8px;padding:2px 0 12px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary)}
.dsa-approvals{display:flex;flex-direction:column;gap:8px}
/* Approval takeover: ApprovalPanel.module.css:1-18 (warn-secondary border,
   xl radius, input-major fill, lv2 shadow), :20-29 strip, :31-46 body,
   :155-168 command + action row. */
.dsa-approval{display:flex;flex-direction:column;overflow:hidden;width:100%;box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-card-fill)}
.dsa-approval-bar{display:flex;align-items:center;gap:8px;padding:9px 12px 4px;color:var(--dsw-alias-state-warn-primary);font-size:12px;line-height:18px}
.dsa-approval-main{display:flex;flex-direction:column;gap:6px;padding:0 12px 10px}
.dsa-approval-title{font-size:14px;font-weight:500;line-height:22px;color:var(--dsw-alias-label-primary)}
.dsa-approval-body{font-family:var(--ds-font-family-code);font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary);word-break:break-all;overflow-wrap:anywhere}
.dsa-approval-actions{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end}
.dsa-rowdot{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-caption)}
/* 32px host row (Rows.module.css): 14/20 title, 10/16 tertiary trailing. */
.dsa-rowitem{display:flex;align-items:center;gap:8px;box-sizing:border-box;width:100%;height:32px;padding:0 8px;border:0;border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:20px;text-align:left;cursor:pointer}
.dsa-rowitem:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsa-rowtitle{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsa-rowtime{flex:none;font-size:10px;line-height:16px;color:var(--dsw-alias-label-tertiary);margin-inline-end:-1px}
.dsa-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;height:100%;padding:24px;text-align:center}
.dsa-note{font-size:14px;line-height:22px;color:var(--dsw-alias-label-secondary)}
.dsa-hint{font-size:12px;line-height:18px;color:var(--dsw-alias-label-caption)}
.dsa-toast{display:flex;align-items:center;gap:8px;margin:8px auto 0;width:min(calc(100% - 64px),var(--dsa-col));padding:4px 8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.dsa-toast[data-kind=err]{color:var(--dsw-alias-state-error-primary)}
.dsa-workspace-picker{position:absolute;bottom:calc(100% + 4px);left:var(--dsa-side);z-index:30;display:flex;flex-direction:column;width:min(320px,calc(100% - 2 * var(--dsa-side)));box-sizing:border-box;max-height:min(55vh,400px);overflow:auto;overscroll-behavior:contain;padding:6px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-menu-surface-fill,var(--dsw-alias-bg-elevated,var(--dsw-alias-bg-base)));box-shadow:var(--dsw-elevation-panel)}
.dsa-workspace-picker > nav{min-height:0}
.dsa-workspace-picker > :not(nav){flex:none}
.dsa-sessions-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 8px 8px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary)}
.dsa-linkbtn{min-height:28px;border:0;background:transparent;color:var(--dsw-alias-link,var(--dsw-alias-state-business-primary));font:inherit;font-size:12px;line-height:18px;cursor:pointer;padding:2px 6px;border-radius:var(--dsw-radius-sm)}
.dsa-linkbtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsa-linkbtn:disabled{opacity:.55;cursor:default}
.dsa-sessions-list{display:flex;flex-direction:column;gap:2px;min-height:0;overflow-y:auto}
.dsa-session-row{cursor:pointer}
.dsa-session-row[data-current=true]{background:var(--dsw-alias-interactive-bg-hover)}
.dsa-session-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;line-height:20px}
.dsa-session-meta,.dsa-session-row .dsa-rowtime{flex:none;font-size:10px;line-height:16px;color:var(--dsw-alias-label-tertiary)}
.dsa-detail-sec{display:flex;flex-direction:column;gap:6px;padding-top:8px}
.dsa-detail-label{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}
.dsa-detail-q{font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary);white-space:pre-wrap}
.dsa-decision-summary{font-size:14px;line-height:22px;font-weight:600;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.dsa-decision-impact{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dsa-decision-details{margin-top:2px}
.dsa-decision-details > summary{cursor:pointer;list-style:none;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dsa-decision-details > summary::-webkit-details-marker{display:none}
.dsa-decision-details > summary::before{content:'▸ '}
.dsa-decision-details[open] > summary::before{content:'▾ '}
.dsa-decision-details > pre{max-height:220px;overflow:auto;margin:6px 0 0;padding:8px 9px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font:11px/1.55 var(--dsw-font-mono,monospace);white-space:pre-wrap;overflow-wrap:anywhere}
.dsa-answer-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.dsa-answer-row > button{max-width:100%;min-width:0}
.dsa-answer-row > span{flex:1;min-width:0}
.dsa-answer-input{flex:1;min-width:0;box-sizing:border-box;height:32px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;outline:none}
.dsa-answer-input:focus{border-color:var(--dsw-alias-state-business-primary)}
.dsa-source-form{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;min-width:0}
.dsa-source-form > .dsa-answer-input{flex:1 1 120px;min-width:0;max-width:100%}
.dsa-source-row{overflow-wrap:anywhere}
.dsa-impact-row{overflow-wrap:anywhere}
.dsa-impact-row .dsa-linkbtn{text-align:left;padding-left:0}
.dsa-attention-card{display:flex;flex-direction:column;gap:8px;overflow-wrap:anywhere;box-sizing:border-box;width:100%;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-card-fill)}
.dsa-attention-title{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsa-attention-desc{color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}
.dsa-preview-pane,.dsa-preview-content{flex:1;min-height:0;display:flex;flex-direction:column}
.dsa-preview-content{overflow:auto;padding:12px}
.dsa-preview-content > *{min-width:0;max-width:100%;overflow-wrap:anywhere}
.dsa-preview-content :is(pre,table){max-width:100%;overflow:auto}
.dsa-preview-content table{display:block}
.dsa-preview-tools{display:flex;align-items:flex-start;justify-content:flex-end;gap:6px;flex-wrap:wrap;flex:none;padding:6px 8px;border-bottom:.5px solid var(--dsw-alias-border-l3)}
.dsa-preview-primary{min-height:28px;padding:2px 10px;border:0;border-radius:999px;background:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary-inverse,#fff);font:inherit;font-size:12px;line-height:18px;cursor:pointer}
.dsa-preview-more{position:relative}
.dsa-preview-more summary{min-height:28px;padding:5px 8px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px;list-style:none;cursor:pointer}
.dsa-preview-more summary::-webkit-details-marker{display:none}
.dsa-preview-menu{position:absolute;top:calc(100% + 4px);right:0;z-index:5;display:grid;min-width:150px;max-width:min(240px,80vw);padding:5px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-elevated,var(--dsw-alias-bg-base));box-shadow:var(--dsw-elevation-panel)}
.dsa-preview-menu > *{text-align:left}
.dsa-preview-img{display:block;max-width:100%;border-radius:var(--dsw-radius-sm)}
.dsa-preview-thumb{display:block;align-self:flex-start;max-width:100%;padding:0;border:0;background:none;cursor:zoom-in}
.dsa-preview-frame{width:100%;flex:1;min-height:220px;border:0;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-base)}
.dsa-preview-text{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}
.dsa-chip{height:28px;padding:0 12px;border:0;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;cursor:pointer}
.dsa-chip:hover{background:var(--dsw-alias-interactive-bg-hover-solid)}
.dsa-more-groups{display:grid;gap:14px}
.dsa-more-group{display:grid;gap:8px;min-width:0}
.dsa-more-group-title{margin:0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;font-weight:500}
.dsa-more-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
.dsa-more-settings-view{display:grid;gap:10px;min-width:0}
.dsa-more-back{justify-self:start}
.dsa-more-settings-toggle{display:grid;grid-template-columns:20px minmax(0,1fr) 16px;align-items:center;gap:8px;width:100%;min-height:44px;padding:8px 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;line-height:20px;text-align:left;cursor:pointer}
.dsa-more-settings-toggle:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsa-more-settings-toggle:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.dsa-plan-summary{margin:0;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;white-space:pre-wrap;overflow-wrap:anywhere}
.dsa-error-details{margin-top:8px;color:var(--dsw-alias-label-tertiary);font-size:11px}
.dsa-error-details summary{cursor:pointer}
.dsa-error-details pre{max-height:160px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
.dsa-more-card{display:grid;grid-template-columns:32px minmax(0,1fr);align-items:center;gap:9px;width:100%;min-width:0;min-height:44px;box-sizing:border-box;padding:6px 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-card-fill);color:inherit;font:inherit;text-align:left;cursor:pointer}
.dsa-more-card:hover{background:var(--dsw-alias-card-fill-hover,var(--dsw-alias-interactive-bg-hover))}
.dsa-more-card:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.dsa-more-card-icon{display:grid;place-items:center;width:32px;height:32px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-card-tile-fill,var(--dsw-specific-selector));color:var(--dsw-alias-link)}
.dsa-more-card-copy{display:grid;gap:2px;min-width:0}
.dsa-more-card-copy strong{font-size:13px;line-height:20px;font-weight:500;overflow-wrap:anywhere}
.dsa-more-card-copy span{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.dsa-more-panel{display:flex;flex:1;min-width:0;min-height:0;flex-direction:column;outline:none}
.dsa-more-head{display:flex;align-items:center;gap:6px;flex:none;min-height:42px;padding:4px 0 8px;border-bottom:.5px solid var(--dsw-alias-border-l3)}
.dsa-more-head h2{flex:1;min-width:0;margin:0;font:inherit;font-size:14px;line-height:20px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsa-more-content{display:grid;align-content:start;gap:10px;min-width:0;padding:10px 0 16px}
.dsa-more-section{display:grid;gap:7px;min-width:0;padding:10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-card-fill)}
.dsa-more-section h3{margin:0;font-size:13px;line-height:20px;font-weight:500}
.dsa-more-form{display:grid;gap:8px;min-width:0}
.dsa-more-field{display:grid;grid-template-columns:minmax(92px,.8fr) minmax(0,1.2fr);align-items:center;gap:8px;min-width:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.dsa-more-field > :is(input,select,textarea){width:100%;min-width:0;box-sizing:border-box}
.dsa-more-field input[type=checkbox]{width:16px;height:16px;justify-self:start;accent-color:var(--dsw-alias-state-business-primary)}
.dsa-more-check{display:flex;align-items:center;gap:7px;min-width:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsa-more-check input{flex:none;accent-color:var(--dsw-alias-state-business-primary)}
.dsa-more-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.dsa-more-actions > button{max-width:100%;min-width:0;white-space:normal;overflow-wrap:anywhere}
.dsa-more-list{display:grid;gap:6px;min-width:0}
.dsa-more-row{display:grid;gap:6px;min-width:0;padding:9px 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-base)}
.dsa-more-row-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;min-width:0}
.dsa-more-row-title{flex:1;min-width:0;font-size:13px;line-height:20px;font-weight:500;overflow-wrap:anywhere}
.dsa-more-meta{display:flex;flex-wrap:wrap;gap:3px 9px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;overflow-wrap:anywhere}
.dsa-more-error{padding:9px 10px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-state-error-tertiary,var(--dsw-alias-interactive-bg-hover));color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.dsa-more-technical{margin-top:6px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.dsa-more-technical summary{cursor:pointer;list-style:none}
.dsa-more-technical summary::before{content:'▸ ';color:var(--dsw-alias-label-tertiary)}
.dsa-more-technical[open] summary::before{content:'▾ '}
.dsa-more-technical[open] > :last-child{margin-top:6px}
.dsa-more-code{max-height:180px;overflow:auto;margin:0;padding:9px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font:11px/1.55 var(--dsw-font-mono,monospace);white-space:pre-wrap;overflow-wrap:anywhere}
.dsa-more-editor{display:grid;gap:8px;min-width:0}
.dsa-more-editor textarea.dsa-answer-input{height:auto;min-height:64px;padding-block:7px;resize:vertical}
.dsa-more-row textarea.dsa-answer-input{height:auto;min-height:96px;padding-block:7px;resize:vertical}
.dsa-more-confirm{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0;padding:7px 8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-state-warning-tertiary,var(--dsw-alias-interactive-bg-hover));font-size:12px;line-height:18px}
.dsa-more-confirm > span{min-width:0;overflow-wrap:anywhere}
.dsa-more-success{padding:8px 10px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-state-success-tertiary,var(--dsw-alias-card-fill));color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.dsa-more-token{max-height:96px;user-select:all}
.dsa-more-row[data-enabled=false]{opacity:.72}
.dsa-more-rowactions{display:flex;flex-wrap:wrap;gap:4px 8px;min-width:0}
.dsa-more-rowactions .dsa-linkbtn{padding-left:0}
.dsa-more-statgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.dsa-more-stat{display:grid;gap:2px;min-width:0;padding:8px 9px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md)}
.dsa-runtime-frame{display:block;width:100%;max-height:320px;object-fit:contain;background:var(--dsw-alias-bg-base);border-radius:var(--dsw-radius-md)}
.dsa-more-stat strong{font-size:16px;line-height:22px;font-weight:500;overflow-wrap:anywhere}
.dsa-more-stat span{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.dsa-plan-issue[data-severity=block]{border-color:var(--dsw-alias-state-error-primary)}
.dsa-plan-issue[data-severity=warning]{border-color:var(--dsw-alias-state-warn-primary)}
.dsa-voice-status{display:flex;align-items:center;gap:6px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
.dsa-voice-status[data-state=recording]::before{content:'';width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-error-primary);animation:dsa-voice-pulse 1s ease-in-out infinite}
@keyframes dsa-voice-pulse{50%{opacity:.35}}
.dsa-add[data-voice=true]{color:var(--dsw-alias-state-error-primary)}
@media (prefers-reduced-motion:reduce){.dsa-send,.dsa-spin,.dsa-voice-status[data-state=recording]::before,.dsa-typing *{animation:none!important;transition:none!important}}
@container dsa-rail (max-width:375px){
  .dsa-more-grid{grid-template-columns:minmax(0,1fr)}
  .dsa-more-field{grid-template-columns:minmax(0,1fr);gap:4px}
  .dsa-more-row-head{flex-wrap:wrap}
  .dsa-more-statgrid{grid-template-columns:minmax(0,1fr)}
}
`

    /** A plugin reload can leave the previous bundle's sheet in the same document. */
    function ensureStyle() {
      if (typeof document === 'undefined' || !document.head) return
      const current = document.getElementById(STYLE_ID)
      if (current) {
        if (current.textContent !== CSS) current.textContent = CSS
        return
      }
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      document.head.appendChild(style)
    }

    /** Host icon, or nothing when the primitives module is absent. */
    function Icon(props) {
      const component = ICONS[props.of]
      if (!isComponent(component)) return null
      return h(component, { size: props.size ?? 16, className: props.className })
    }

    /** Local echo while a sent message waits for the host to accept it. */
    let localSeq = 0

    /** One text run out of a content-part array. */
    function contentText(content) {
      if (typeof content === 'string') return content
      if (!Array.isArray(content)) return ''
      return content
        .filter(part => part && part.type === 'text' && typeof part.text === 'string')
        .map(part => part.text)
        .join('')
    }

    /** JSON call against the same-origin relay. */
    async function call(path, init) {
      const options = { cache: 'no-store', ...(init ?? {}) }
      const headers = { accept: 'application/json', ...(init?.headers ?? {}) }
      if (init && init.body) headers['content-type'] = 'application/json'
      options.headers = headers
      const response = await fetch(`${API}${path}`, options)
      let body = null
      try {
        body = await response.json()
      } catch {
        // A non-JSON answer means the relay or a gate answered instead.
      }
      if (!response.ok || body?.ok === false) {
        const error = new Error(body?.error?.summary ?? body?.message ?? `HTTP ${response.status}`)
        error.hint = body?.error?.hint ?? body?.hint ?? ''
        error.status = response.status
        // Some intentional handoffs (notably market installation) return a
        // useful, non-executed plan in the error body. Keep it renderable.
        error.data = body?.data ?? null
        throw error
      }
      return body?.data ?? null
    }

    function wait(ms) {
      return new Promise(resolve => setTimeout(resolve, ms))
    }

    function initialMore() {
      return {
        panel: null,
        loading: false,
        error: '',
        notifications: null,
        capabilities: null,
        capabilityResult: null,
        mcpDraft: { name: '', transport: 'stdio', command: 'node', args: '', url: '', env: '', timeoutMs: '' },
        loadedSkill: null,
        memory: null,
        memoryQuery: '',
        repoWiki: null,
        repoWikiPath: '',
        repoWikiQuery: '',
        repoWikiCard: null,
        runtime: null,
        runtimeDraft: { source: 'auto', confirmStop: false, live: true, frameView: null, streamError: '', cursor: 0 },
        runtimeActionResult: null,
        evidence: null,
        evidenceRunId: '',
        cost: null,
        routeDraft: { role: 'worker', complexity: 'medium', tokens: '4000' },
        routeResult: null,
        costBudgetDraft: { currency: 'USD', amount: '1' },
        profiles: null,
        profileDraft: assistantDraftFromProfile(null),
        devices: null,
        pairing: null,
        shares: null,
        market: null,
        cloudWorker: null,
        cloudWorkers: [],
        cloudDraft: null,
        cloudWorkerId: '',
        cloudActionResult: null,
        automations: null,
        automationDraft: automationDraftFromRule(null),
        automationEditId: null,
        automationPreview: null,
        automationExecutions: null,
        automationActionResult: null,
        shareDraft: { artifactId: '', role: 'viewer', ttlMs: 604800000 },
        marketQuery: '',
        marketDetail: null,
        marketHandoff: null,
        marketImport: null,
        planPreview: null,
        planApproval: null,
        planHandoff: null,
        planDraft: { goal: '', constraints: '', tasks: '', allow: 'read, write', deny: 'shell.execute, network', isolation: 'workspace', budget: '' },
        planRunId: null,
        planBusy: false,
        shareBusy: false,
        lastShare: null,
        busy: {},
        confirming: {},
      }
    }

    function listOf(value, ...keys) {
      if (Array.isArray(value)) return value
      for (const key of keys) {
        if (Array.isArray(value?.[key])) return value[key]
      }
      return []
    }

    function shortText(value) {
      if (typeof value === 'string') return value.trim()
      if (value == null) return ''
      if (typeof value === 'object') return String(value.text ?? value.title ?? value.message ?? value.summary ?? '').trim()
      return String(value).trim()
    }

    /** Translate approval internals into a cautious, human-readable risk view. */
    function approvalRiskView(entry = {}) {
      const tool = shortText(entry.toolName) || '未知工具'
      const toolLabel = toolDisplayName(tool)
      const args = typeof entry.callArguments === 'string' ? entry.callArguments : JSON.stringify(entry.callArguments ?? '')
      const riskSummary = shortText(entry.riskSummary)
      const recommendation = shortText(entry.recommendation)
      let parameterHint = '未提供参数，请确认调用范围。'
      if (args) {
        try {
          const parsed = JSON.parse(args)
          const keys = parsed && typeof parsed === 'object' ? Object.keys(parsed).slice(0, 3) : []
          parameterHint = keys.length ? '参数涉及操作目标、内容或范围，请核对后再继续。' : '参数包含文本内容，请核对目标与作用域。'
        } catch {
          parameterHint = '参数包含文本内容，请核对目标与作用域。'
        }
      }
      const fallbackImpact = /(^|[._])(delete|remove|write|execute|exec|shell|send|deploy|pay|purchase)([._]|$)/i.test(tool)
        ? `「${toolLabel}」可能修改文件、执行命令或影响外部服务。${parameterHint}`
        : /(^|[._])(read|get|list|search|query|fetch)([._]|$)/i.test(tool)
          ? `「${toolLabel}」预计读取信息，但仍会访问当前工作区或外部服务。${parameterHint}`
          : `即将调用「${toolLabel}」，实际影响取决于参数。${parameterHint}`
      return {
        impact: riskSummary || fallbackImpact,
        recommendation: recommendation || '请展开技术详情核对工具与参数，再决定是否允许。',
        details: [['工具', tool], ['参数', args || '无'], ...(entry.reason ? [['说明', shortText(entry.reason)]] : [])],
      }
    }

    function messageStatusRows(message = {}) {
      const rows = []
      for (const [key, label] of [['nextSteps', '下一步'], ['blockers', '阻塞']]) {
        const values = Array.isArray(message[key]) ? message[key] : message[key] == null ? [] : [message[key]]
        values.map(shortText).filter(Boolean).slice(0, 3).forEach(value => rows.push({ key, label, value }))
      }
      return rows
    }

    const GLOBAL_ASSISTANT_ID = 'global-assistant'
    const CANDIDATE_PLAN_ROUTER_VERSION = 'candidate-plan-v1'

    function globalAssistantOf(profiles) {
      const assistants = listOf(profiles, 'profiles', 'items').filter(profile => profile?.role === 'assistant')
      return assistants.find(profile => profile.id === GLOBAL_ASSISTANT_ID) ?? assistants[0] ?? null
    }

    function commaList(value) {
      return [...new Set((Array.isArray(value) ? value : String(value ?? '').split(','))
        .map(item => String(item).trim()).filter(Boolean))]
    }

    function assistantDraftFromProfile(profile) {
      return {
        name: profile?.name ?? '超级智能体',
        avatar: profile?.avatar ?? 'assistant',
        provider: profile?.provider ?? '',
        model: profile?.model ?? '',
        tools: commaList(profile?.tools ?? ['read_file']).join(', '),
        permissions: commaList(profile?.permissions ?? ['workspace.read', 'memory.global']).join(', '),
        expectedRevision: profile?.revision ?? null,
        dirty: false,
      }
    }

    /** The reserved identity and fixed global scopes never come from form input. */
    function assistantProfilePayload(draft = {}, profiles = null) {
      const editable = {
        name: String(draft.name ?? '').trim(),
        avatar: String(draft.avatar ?? '').trim() || null,
        provider: String(draft.provider ?? '').trim() || null,
        model: String(draft.model ?? '').trim() || null,
        tools: commaList(draft.tools),
        permissions: commaList(draft.permissions),
        memoryScope: 'global',
        workspaceScope: 'global',
      }
      if (!editable.name) throw new Error('超级智能体名称不能为空')
      const assistants = listOf(profiles, 'profiles', 'items').filter(profile => profile?.role === 'assistant')
      if (assistants.length > 1) throw new Error('检测到多个助理档案，请先修正档案存储')
      const assistant = assistants[0] ?? null
      if (!assistant) return { action: 'create', profile: { id: GLOBAL_ASSISTANT_ID, role: 'assistant', ...editable } }
      if (assistant.id !== GLOBAL_ASSISTANT_ID) throw new Error('超级智能体必须使用保留 ID global-assistant')
      const expectedRevision = draft.expectedRevision ?? assistant.revision
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw new Error('超级智能体缺少有效的修订号')
      return { action: 'update', id: GLOBAL_ASSISTANT_ID, expectedRevision, patch: editable }
    }

    function candidatePlanBlocked(preview) {
      return preview?.status === 'blocked' || preview?.canApprove === false || listOf(preview?.blocks).length > 0
    }

    function routerSupportsCandidatePlans(router) {
      return router?.planExecution === CANDIDATE_PLAN_ROUTER_VERSION
    }

    /**
     * Build the future Router handoff only from a server-approved credential.
     * The current Router does not advertise this contract, so callers must gate
     * the request on routerSupportsCandidatePlans rather than dropping these
     * fields into an ordinary chat submission.
     */
    function candidatePlanRouterSubmission(preview, approval, requestId) {
      if (preview?.kind !== 'candidate-plan-preview' || candidatePlanBlocked(preview)) {
        throw new Error('阻塞计划或非候选计划不能运行')
      }
      const input = preview.inputSnapshot
      if (!input || typeof input !== 'object' || !Array.isArray(input.subtasks) || !input.subtasks.length
        || input.goal == null || input.project == null || !input.permissionScope || !input.runtime) {
        throw new Error('候选预览缺少执行输入，不能绑定运行')
      }
      const digest = preview.planDigest
      if (typeof digest !== 'string' || !digest || approval?.kind !== 'plan-approval-credential'
        || approval?.state !== 'approved' || approval?.planDigest !== digest || approval?.executionStarted !== false) {
        throw new Error('批准凭据与候选计划摘要不匹配')
      }
      if (!requestId) throw new Error('运行提交缺少请求 ID')
      return {
        id: requestId,
        text: typeof input.goal === 'string' ? input.goal : JSON.stringify(input.goal),
        project: typeof input.project === 'string' ? input.project : null,
        target: null,
        intent: 'task',
        planApproval: approval,
        candidatePlan: input,
      }
    }

    function latestRun(model) {
      const listed = [...(model.workbench?.runs ?? []), ...(model.runs ?? [])]
      const unique = new Map(listed.filter(run => run?.id).map(run => [run.id, run]))
      return [...unique.values()].sort((left, right) =>
        timeValue(right.finishedAt, right.startedAt, right.createdAt, right.updatedAt)
        - timeValue(left.finishedAt, left.startedAt, left.createdAt, left.updatedAt))[0] ?? null
    }

    function planFromRun(model, run) {
      const subtasks = listOf(run?.subtasks).map((task, index) => {
        const usage = task.usage ?? {}
        return {
          id: String(task.id ?? task.childId ?? task.key ?? task.index ?? index),
          title: task.title ?? task.goal ?? `工作线 ${index + 1}`,
          ...(task.description ? { description: task.description } : {}),
          ...(task.model ? { model: task.model } : {}),
          ...(Array.isArray(task.dependsOn) ? { dependsOn: task.dependsOn } : {}),
          ...(Array.isArray(task.capabilities) ? { capabilities: task.capabilities } : {}),
          ...(Array.isArray(task.operations) ? { operations: task.operations } : {}),
          inputTokens: task.inputTokens ?? task.estimatedInputTokens ?? usage.inputTokens ?? usage.promptTokens ?? 0,
          outputTokens: task.outputTokens ?? task.estimatedOutputTokens ?? usage.outputTokens ?? usage.completionTokens ?? 0,
          ...(task.cacheReadTokens ?? usage.cacheReadTokens
            ? { cacheReadTokens: task.cacheReadTokens ?? usage.cacheReadTokens } : {}),
        }
      })
      const capabilities = [...new Set([
        ...listOf(run?.capabilities),
        ...subtasks.flatMap(task => listOf(task.capabilities)),
        ...subtasks.filter(task => task.model).map(task => `model.${task.model}`),
      ].filter(Boolean))]
      const workspace = taskWorkspace(model, run).cwd
      return {
        goal: {
          id: run.goalId ?? run.id,
          title: run.title ?? run.goal ?? '任务计划',
          description: String(run.output ?? run.report ?? '').slice(0, 4000),
        },
        plan: { subtasks },
        capabilities,
        ...(workspace ? { workspace } : {}),
      }
    }

    function formatMicros(value, currency = '') {
      if (!Number.isSafeInteger(value) || value < 0) return '未定价'
      const amount = value / 1_000_000
      return `${currency ? `${currency} ` : ''}${amount.toLocaleString(undefined, { maximumFractionDigits: 6 })}`
    }

    function artifactIdOf(item = {}) {
      const href = String(item.href ?? item.path ?? '')
      return item.id ?? item.artifactId ?? (item.runId ? `${item.runId}:${href}` : href)
    }

    const AUTOMATION_EVENTS = ['started', 'completed', 'failed', 'cancelled', 'budget']
    const EMPTY_AUTOMATION_DRAFT = Object.freeze({
      name: '', description: '', triggerType: 'cron', cron: '0 9 * * *', timeZone: 'UTC',
      everyMs: '300000', source: '', eventTypes: '', prompt: '', relativePath: 'artifacts/automation.md',
      events: ['completed', 'failed'], maxRuns: '', maxModelCalls: '', maxTokens: '', maxCost: '',
    })

    function integerOrNull(value) {
      if (value === '' || value === null || value === undefined) return null
      const number = Number(value)
      // Preserve invalid numeric input for server-side validation instead of
      // silently turning a malformed budget into an unlimited one.
      return Number.isFinite(number) ? number : String(value)
    }

    function automationDraftFromRule(rule) {
      if (!rule) return { ...EMPTY_AUTOMATION_DRAFT, events: [...EMPTY_AUTOMATION_DRAFT.events] }
      const trigger = rule.trigger ?? {}
      return {
        ...EMPTY_AUTOMATION_DRAFT,
        name: rule.name ?? '', description: rule.description ?? '', triggerType: trigger.type ?? 'cron',
        cron: trigger.cron ?? EMPTY_AUTOMATION_DRAFT.cron, timeZone: trigger.timeZone ?? 'UTC',
        everyMs: String(trigger.everyMs ?? EMPTY_AUTOMATION_DRAFT.everyMs), source: trigger.source ?? '',
        eventTypes: (trigger.eventTypes ?? []).join(', '), prompt: rule.action?.prompt ?? '',
        relativePath: rule.output?.relativePath ?? EMPTY_AUTOMATION_DRAFT.relativePath,
        events: [...(rule.notify?.events ?? EMPTY_AUTOMATION_DRAFT.events)],
        maxRuns: rule.budget?.maxRuns == null ? '' : String(rule.budget.maxRuns),
        maxModelCalls: rule.budget?.maxModelCalls == null ? '' : String(rule.budget.maxModelCalls),
        maxTokens: rule.budget?.maxTokens == null ? '' : String(rule.budget.maxTokens),
        maxCost: rule.budget?.maxCost == null ? '' : String(rule.budget.maxCost),
      }
    }

    /** Convert only the fields owned by this form; the server remains authoritative. */
    function automationRuleFromDraft(draft = EMPTY_AUTOMATION_DRAFT) {
      const trigger = draft.triggerType === 'every'
        ? { type: 'every', everyMs: integerOrNull(draft.everyMs) }
        : draft.triggerType === 'source'
          ? { type: 'source', source: String(draft.source ?? '').trim(),
            ...(String(draft.eventTypes ?? '').trim()
              ? { eventTypes: String(draft.eventTypes).split(',').map(value => value.trim()).filter(Boolean) } : {}) }
          : { type: 'cron', cron: String(draft.cron ?? '').trim(), timeZone: String(draft.timeZone ?? '').trim() || 'UTC' }
      return {
        name: String(draft.name ?? '').trim(), description: String(draft.description ?? '').trim(),
        trigger, action: { type: 'run', prompt: String(draft.prompt ?? '').trim() },
        output: { relativePath: String(draft.relativePath ?? '').trim() },
        notify: { events: [...(draft.events ?? [])] },
        budget: {
          maxRuns: integerOrNull(draft.maxRuns), maxModelCalls: integerOrNull(draft.maxModelCalls),
          maxTokens: integerOrNull(draft.maxTokens), maxCost: integerOrNull(draft.maxCost),
        },
      }
    }

    function automationTriggerLabel(rule) {
      const trigger = rule?.trigger ?? {}
      if (trigger.type === 'every') return `每 ${Math.max(1, Math.round((trigger.everyMs ?? 0) / 60000))} 分钟`
      if (trigger.type === 'source') return `来源 ${trigger.source ?? '—'}${trigger.eventTypes?.length ? `：${trigger.eventTypes.join('、')}` : ''}`
      return `${trigger.cron ?? '—'} (${trigger.timeZone ?? 'UTC'})`
    }

    function availableArtifacts(model) {
      const candidates = [
        ...(model.artifacts ?? []), ...overviewArtifacts(model),
        ...(model.workbench?.runs ?? []).flatMap(run => run.artifacts ?? []),
        ...(model.detail?.artifacts ?? []), ...(model.preview?.item ? [model.preview.item] : []),
      ]
      const unique = new Map()
      for (const item of candidates) {
        if (!item || typeof item !== 'object') continue
        const id = String(item.id ?? item.artifactId ?? '')
        if (/^art_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(id)) {
          unique.set(id, { ...item, shareId: id })
        }
      }
      return [...unique.values()]
    }

    function shareUrlOf(result) {
      if (result?.url) return result.url
      const token = result?.token ?? result?.share?.token
      return token ? `${API.replace(/\/console$/, '')}/share/${encodeURIComponent(token)}` : ''
    }

    function marketInstallCommand(result) {
      const handoff = result?.handoff ?? result ?? {}
      const item = handoff.package ?? {}
      if (!item.name) return ''
      const registry = handoff.registry ? ` --registry ${shellQuote(handoff.registry)}` : ''
      // A display-only handoff. Scripts stay disabled; this string is never run
      // by the browser and the host must review it before using another tool.
      return `npm install --ignore-scripts${registry} '${`${item.name}@${item.version}`.replaceAll("'", "'\\''")}'`
    }

    function shellQuote(value) {
      const text = String(value)
      return /^[A-Za-z0-9_./:@=-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`
    }

    function cloudWorkSpecFromDraft(model, draft = {}) {
      const runId = String(draft.runId ?? '').trim()
      const subtaskId = String(draft.subtaskId ?? '').trim()
      const attempt = Number(draft.attempt)
      const project = model.project?.cwd ?? taskWorkspace(model, { id: runId }).cwd ?? ''
      const requestedDeadline = draft.deadline ? new Date(draft.deadline) : new Date(Date.now() + Math.max(1, Number(draft.maxWallSeconds) || 900) * 1000)
      const deadline = Number.isFinite(requestedDeadline.getTime()) ? requestedDeadline.toISOString() : String(draft.deadline)
      const budget = {}
      for (const [field, key] of [['maxTokens', 'maxTokens'], ['maxCostUsd', 'maxCostUsd'],
        ['maxWallSeconds', 'maxWallSeconds'], ['maxToolCalls', 'maxToolCalls']]) {
        const value = draft[field]
        if (value !== '' && value !== null && value !== undefined && Number.isFinite(Number(value))) budget[key] = Number(value)
      }
      return {
        run: { id: runId }, subtask: { id: subtaskId }, attempt,
        repoSnapshot: { provider: 'local', ref: String(draft.repoSnapshot ?? project).trim() },
        prompt: String(draft.prompt ?? '').trim(),
        model: { provider: String(draft.modelProvider ?? model.more?.cloudWorker?.provider ?? 'host').trim(),
          ref: String(draft.modelRef ?? model.more?.cloudWorker?.model ?? 'default').trim() },
        toolScope: { allow: String(draft.toolAllow ?? '').split(',').map(value => value.trim()).filter(Boolean) },
        approvalScope: { mode: draft.approvalMode ?? 'manual' },
        budget, deadline,
        checkpoint: { ref: String(draft.checkpointRef ?? `checkpoint:${runId}:${subtaskId}:${attempt}`).trim() },
      }
    }

    function cloudDraftFromModel(model) {
      const run = model.detail?.id ? model.detail : latestRun(model)
      const deadline = new Date(Date.now() + 900000)
      const local = new Date(deadline.getTime() - deadline.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
      return {
        runId: run?.id ?? '', subtaskId: run ? `${run.id}:cloud` : '', attempt: '1',
        repoSnapshot: model.project?.cwd ?? taskWorkspace(model, run ?? {}).cwd ?? '',
        prompt: run?.goal ?? run?.title ?? '', modelProvider: model.more?.cloudWorker?.provider ?? 'host',
        modelRef: model.more?.cloudWorker?.model ?? run?.model ?? 'default', toolAllow: '',
        approvalMode: 'manual', maxTokens: '', maxCostUsd: '', maxWallSeconds: '900', maxToolCalls: '',
        deadline: local, checkpointRef: '', idempotencyKey: '',
      }
    }

    function idempotencyKey(prefix) {
      return `${prefix}:${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}:${Math.random().toString(36).slice(2)}`}`
    }

    function voiceErrorMessage(error) {
      const code = typeof error?.code === 'string' ? error.code : error?.name
      if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError', 'permission-denied'].includes(code)) {
        return '麦克风权限被拒绝，请在浏览器设置中允许后重试。'
      }
      if (['NotFoundError', 'DevicesNotFoundError', 'OverconstrainedError', 'no-device'].includes(code)) {
        return '未检测到可用的麦克风设备。'
      }
      if (['NotReadableError', 'AbortError', 'TrackStartError', 'device-busy'].includes(code)) {
        return '麦克风正被其它应用占用，请稍后重试。'
      }
      if (code === 'unavailable' || error?.status === 503 || /unavailable|remote\.speech/i.test(error?.message ?? '')) {
        return '语音转写服务暂不可用，请稍后重试。'
      }
      if (code === 'empty-recording') return '没有录到音频，请靠近麦克风后重试。'
      if (code === 'audio-too-long') return '录音超过 120 秒，已停止，请分段重试。'
      if (code === 'audio-too-large') return '录音文件过大，请缩短录音后重试。'
      if (['decode-failed', 'decode-unavailable', 'invalid-audio'].includes(code)) return '浏览器无法解码这段录音，请重试。'
      return '语音输入失败，请重试。'
    }

    const MODE_LABELS = { auto: '自动', manual: '手动', unknown: '未知' }
    const BOOL_LABELS = { true: '开启', false: '关闭' }
    const CHANNEL_LABELS = { inbox: '待办中心', push: '系统通知' }
    const SCOPE_LABELS = { chat: '对话', tasks: '任务', inbox: '待办', artifacts: '产物', device: '设备', approval: '审批' }
    const STATUS_LABELS = {
      planning: '规划中', queued: '排队中', running: '进行中', aggregating: '汇总中', verifying: '验收中',
      ready: '待开始', pending: '等待处理', 'needs-decision': '等你决定', succeeded: '已完成', completed: '已完成', partial: '部分完成',
      paused: '已暂停', failed: '失败', stopped: '已停止', 'budget-stopped': '预算用尽', cancelling: '停止中',
      cancelled: '已取消', canceled: '已取消', interrupted: '已中断', skipped: '已跳过', blocked: '受阻', unknown: '未知',
      submitted: '已提交', timed_out: '已超时', finalized: '已交付',
    }

    function friendlyLabel(value, labels, fallback = '未知') {
      const key = String(value ?? '').trim()
      if (!key) return fallback
      return labels[key] ?? (/^[\w-]+$/.test(key) ? fallback : key)
    }

    function friendlyStatus(value) {
      return friendlyLabel(value, STATUS_LABELS)
    }

    function friendlyError(error) {
      const raw = String(error?.message ?? error ?? '').trim()
      if (error?.name === 'AbortError') return { message: '已停止等待发送结果', hint: '草稿已保留；服务端可能已经收到消息，请查看任务状态。' }
      if (/consolePort|ECONNREFUSED|Failed to fetch|fetch failed|NetworkError|HTTP 404|\b404\b/i.test(raw)) {
        return { message: '暂时连不上超级智能体', hint: '请确认 DSH 已启动，然后重试。' }
      }
      if (error?.status === 403) return { message: '没有权限完成此操作', hint: '请检查当前账号或宿主授权后重试。' }
      if (error?.status === 401) return { message: '登录或授权已失效', hint: '请重新授权后重试。' }
      if (/路由模型|llm|provider|AUTH|模型请求/i.test(raw)) {
        return { message: '超级智能体暂时无法使用模型', hint: '请检查 DSH 的模型配置后重试。' }
      }
      if (/HTTP\s*\d{3}|AbortError|TypeError:\s*fetch|undefined|UNKNOWN_|ENOENT|stack trace|fetch failed/i.test(raw)
        || (/^[\x00-\x7f]+$/.test(raw) && !/^[\u4e00-\u9fff]/.test(raw))) {
        return { message: '操作未完成，请重试', hint: '如果问题持续出现，请查看 DSH 运行日志。' }
      }
      return { message: raw || '操作未完成，请重试。', hint: error?.hint ?? '' }
    }

    function releaseVoiceStream(stream) {
      const tracks = typeof stream?.getTracks === 'function' ? stream.getTracks()
        : typeof stream?.getAudioTracks === 'function' ? stream.getAudioTracks() : []
      for (const track of Array.isArray(tracks) ? tracks : []) {
        try { track?.stop?.() } catch { /* release every remaining track */ }
      }
    }

    /** Mix/resample decoded browser audio to the console's 16kHz mono PCM16 WAV. */
    function audioBufferToWav(audio) {
      if (!audio || !Number.isSafeInteger(audio.sampleRate) || audio.sampleRate <= 0
        || !Number.isSafeInteger(audio.length) || audio.length <= 0
        || !Number.isSafeInteger(audio.numberOfChannels) || audio.numberOfChannels <= 0
        || typeof audio.getChannelData !== 'function') {
        throw Object.assign(new Error('录音解码结果为空'), { code: 'invalid-audio' })
      }
      const durationMs = audio.length * 1000 / audio.sampleRate
      if (durationMs > 120_000) throw Object.assign(new Error('录音超过 120 秒'), { code: 'audio-too-long' })
      const count = Math.ceil(audio.length * 16_000 / audio.sampleRate)
      if (count <= 0 || 44 + count * 2 > 10 * 1024 * 1024) {
        throw Object.assign(new Error('录音文件过大'), { code: 'audio-too-large' })
      }
      const channels = Array.from({ length: audio.numberOfChannels }, (_, channel) => {
        const data = audio.getChannelData(channel)
        if (!data || data.length < audio.length) throw Object.assign(new Error('录音数据不完整'), { code: 'invalid-audio' })
        return data
      })
      const pcm = new Int16Array(count)
      const ratio = audio.sampleRate / 16_000
      for (let index = 0; index < count; index += 1) {
        const position = index * ratio
        const left = Math.min(Math.floor(position), audio.length - 1)
        const right = Math.min(left + 1, audio.length - 1)
        const fraction = position - left
        let sample = 0
        for (const channel of channels) {
          const from = Number.isFinite(channel[left]) ? channel[left] : 0
          const to = fraction === 0 ? from : Number.isFinite(channel[right]) ? channel[right] : from
          sample += from + (to - from) * fraction
        }
        sample = Math.max(-1, Math.min(1, sample / channels.length))
        pcm[index] = Math.round(sample < 0 ? sample * 32768 : sample * 32767)
      }
      const bytes = new Uint8Array(44 + pcm.length * 2)
      const view = new DataView(bytes.buffer)
      const text = (offset, value) => {
        for (let index = 0; index < value.length; index += 1) bytes[offset + index] = value.charCodeAt(index)
      }
      text(0, 'RIFF')
      view.setUint32(4, 36 + pcm.length * 2, true)
      text(8, 'WAVE')
      text(12, 'fmt ')
      view.setUint32(16, 16, true)
      view.setUint16(20, 1, true)
      view.setUint16(22, 1, true)
      view.setUint32(24, 16_000, true)
      view.setUint32(28, 32_000, true)
      view.setUint16(32, 2, true)
      view.setUint16(34, 16, true)
      text(36, 'data')
      view.setUint32(40, pcm.length * 2, true)
      for (let index = 0; index < pcm.length; index += 1) view.setInt16(44 + index * 2, pcm[index], true)
      return bytes
    }

    function bytesToBase64(bytes) {
      let binary = ''
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
      }
      return globalThis.btoa(binary)
    }

    async function recordedBlobToWav(blob) {
      const AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext
      if (typeof AudioContext !== 'function') {
        throw Object.assign(new Error('浏览器不支持 AudioContext'), { code: 'decode-unavailable' })
      }
      const context = new AudioContext()
      try {
        return audioBufferToWav(await context.decodeAudioData(await blob.arrayBuffer()))
      } catch (error) {
        if (error?.name === 'EncodingError') error.code = 'decode-failed'
        throw error
      } finally {
        try { await context.close?.() } catch { /* decoded samples no longer need the context */ }
      }
    }

    /** Push-to-talk lifecycle; a cancelled or superseded request can never insert text. */
    function createVoiceRecorder({ onState, onTranscript, onError }) {
      const browser = globalThis.window ?? globalThis
      const navigator = browser.navigator ?? globalThis.navigator
      const document = browser.document ?? globalThis.document
      const Recorder = browser.MediaRecorder ?? globalThis.MediaRecorder
      let phase = 'idle'
      let active = null
      let generation = 0
      let starting = null
      let timer = null
      let disposed = false
      const cleanups = []
      const setPhase = next => {
        if (phase === next) return
        phase = next
        onState?.(next)
      }
      const clearTimer = () => {
        if (timer !== null) clearTimeout(timer)
        timer = null
      }
      const current = session => !disposed && active === session && session.id === generation
      const release = session => {
        releaseVoiceStream(session.stream)
        session.stream = null
      }
      const fail = (session, error) => {
        clearTimer()
        if (session) {
          session.failure = error
          session.rejectStop?.(error)
          release(session)
          if (session.recorder?.state === 'recording') {
            try { session.recorder.stop() } catch { /* preserve the original failure */ }
          }
        }
        if (!session || current(session)) {
          active = null
          setPhase('idle')
        }
        onError?.(error)
        return error
      }
      const cancel = () => {
        if (disposed) return
        generation += 1
        clearTimer()
        const session = active
        active = null
        if (session) {
          session.resolveStop?.(null)
          release(session)
          if (session.recorder?.state === 'recording') {
            try { session.recorder.stop() } catch { /* cancellation still releases the track */ }
          }
        }
        setPhase('idle')
      }
      const listen = (target, type, handler) => {
        if (typeof target?.addEventListener === 'function') {
          target.addEventListener(type, handler)
          return () => target.removeEventListener?.(type, handler)
        }
        const property = `on${type}`
        const previous = target?.[property]
        if (target) target[property] = handler
        return () => { if (target) target[property] = previous }
      }
      const start = () => {
        if (disposed) return Promise.reject(Object.assign(new Error('语音输入已关闭'), { code: 'disposed' }))
        if (starting) return starting
        if (phase !== 'idle') return Promise.reject(Object.assign(new Error('语音输入正在进行'), { code: 'recording-active' }))
        if (typeof navigator?.mediaDevices?.getUserMedia !== 'function' || typeof Recorder !== 'function') {
          const error = Object.assign(new Error('浏览器不支持录音'), { code: 'recording-unavailable' })
          onError?.(error)
          return Promise.reject(error)
        }
        const id = ++generation
        setPhase('requesting')
        const operation = (async () => {
          let stream
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            })
          } catch (error) {
            if (!disposed && id === generation) fail(null, error)
            return
          }
          if (disposed || id !== generation) {
            releaseVoiceStream(stream)
            return
          }
          const tracks = typeof stream?.getTracks === 'function' ? stream.getTracks() : stream?.getAudioTracks?.() ?? []
          if (!Array.isArray(tracks) || !tracks.length || tracks.every(track => track?.readyState === 'ended')) {
            releaseVoiceStream(stream)
            fail(null, Object.assign(new Error('没有可用的麦克风'), { code: 'no-device' }))
            return
          }
          const session = { id, stream, recorder: null, chunks: [], bytes: 0, mimeType: '', resolveStop: null, rejectStop: null }
          active = session
          try {
            const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
              .find(type => typeof Recorder.isTypeSupported === 'function' && Recorder.isTypeSupported(type)) ?? ''
            session.mimeType = mime
            const recorder = mime ? new Recorder(stream, { mimeType: mime }) : new Recorder(stream)
            session.recorder = recorder
            cleanups.push(listen(recorder, 'dataavailable', event => {
              if (!current(session) || !event?.data?.size) return
              session.bytes += event.data.size
              if (session.bytes > 10 * 1024 * 1024) {
                fail(session, Object.assign(new Error('录音文件过大'), { code: 'audio-too-large' }))
                return
              }
              session.chunks.push(event.data)
            }))
            cleanups.push(listen(recorder, 'stop', () => { if (current(session)) session.resolveStop?.(null) }))
            cleanups.push(listen(recorder, 'error', event => {
              if (current(session)) fail(session, event?.error ?? new Error('录音失败'))
            }))
            recorder.start(250)
          } catch (error) {
            fail(session, error)
            return
          }
          setPhase('recording')
          timer = setTimeout(() => { stop().catch(error => { if (current(active)) fail(active, error) }) }, 120_000)
        })()
        starting = operation
        return operation.finally(() => { if (starting === operation) starting = null })
      }
      const stop = () => {
        if (disposed || phase === 'idle') return Promise.resolve(null)
        if (phase === 'requesting') { cancel(); return Promise.resolve(null) }
        const session = active
        if (!session?.recorder) return Promise.resolve(null)
        if (session.stopping) return session.stopping
        clearTimer()
        setPhase('transcribing')
        session.stopping = (async () => {
          try {
            await new Promise((resolve, reject) => {
              session.resolveStop = resolve
              session.rejectStop = reject
              try { session.recorder.stop() } catch (error) { reject(error); return }
              release(session)
            })
            if (!current(session)) return null
            if (session.failure) throw session.failure
            if (!session.chunks.length) throw Object.assign(new Error('没有录到音频'), { code: 'empty-recording' })
            const blob = new Blob(session.chunks, { type: session.mimeType || 'audio/webm' })
            const wav = await recordedBlobToWav(blob)
            if (!current(session)) return null
            const result = await call('/voice/transcribe', {
              method: 'POST', body: JSON.stringify({ audio: bytesToBase64(wav), options: {} }),
            })
            if (!current(session)) return null
            const text = typeof result === 'string' ? result : result?.text ?? result?.transcript
            if (typeof text !== 'string' || !text.trim()) throw new Error('转写服务没有返回可编辑文本')
            active = null
            setPhase('idle')
            onTranscript?.(text.trim())
            return text.trim()
          } catch (error) {
            if (!current(session)) return null
            throw fail(session, error)
          }
        })()
        return session.stopping
      }
      const onVisibility = () => { if (document?.hidden) cancel() }
      if (typeof document?.addEventListener === 'function') {
        document.addEventListener('visibilitychange', onVisibility)
        cleanups.push(() => document.removeEventListener?.('visibilitychange', onVisibility))
      }
      for (const type of ['pagehide', 'beforeunload']) {
        if (typeof browser?.addEventListener === 'function') {
          browser.addEventListener(type, cancel)
          cleanups.push(() => browser.removeEventListener?.(type, cancel))
        }
      }
      return {
        start, stop, cancel,
        get state() { return phase },
        dispose() { cancel(); disposed = true; for (const cleanup of cleanups.splice(0)) cleanup() },
      }
    }

    /** Blank model for one panel mount. */
    function initialModel() {
      return {
        phase: 'loading',
        reason: '',
        hint: '',
        sessionId: null,
        capabilities: null,
        messages: [],
        approvals: [],
        runs: [],
        goals: [],
        workbench: null,
        workbenchError: '',
        inboxOpen: false,
        artifacts: [],
        artifactsLoading: false,
        artifactsError: '',
        artifactsQuery: { q: '', kind: '', project: '', from: '', to: '' },
        automation: null,
        automationLoading: false,
        automationError: '',
        more: initialMore(),
        selectedGoalId: null,
        workerSession: null,
        reply: null,
        goalBusy: false,
        toast: null,
        canceling: false,
        approvalBusy: {},
        typing: false,
        sending: false,
        currentId: null,
        routerRevision: -1,
        contextFacts: [],
        sourceBindings: [],
        sourceState: null,
        project: null,
        workspaceSuggestion: null,
        focusedBench: null,
        detail: null,
        detailBusy: false,
        detailError: '',
        detailTarget: null,
        preview: null,
        previewText: '',
        previewError: '',
        previewBusy: false,
        uploadInsert: '',
        uploading: false,
      }
    }

    /** Replace one message in place and keep every other row identical. */
    function patchMessage(messages, id, patch) {
      return messages.map(message => (message.id === id ? { ...message, ...patch } : message))
    }

    // Router snapshots and live session events can describe the same turn with
    // different ids; keep the authoritative read state while folding them.
    function mergeRouterMessages(current = [], incoming = [], now = Date.now()) {
      const used = new Set()
      const timeOf = value => typeof value === 'number' ? value : Date.parse(value) || 0
      const merged = incoming.map(message => {
        let previous = current.find(entry => entry.id === message.id)
        if (!previous && message.role === 'user') {
          previous = current.filter(entry => entry.role === 'user' && entry.text === message.text
            && Math.abs(timeOf(entry.at) - timeOf(message.at)) < 10_000)
            .sort((left, right) => Math.abs(timeOf(left.at) - timeOf(message.at)) - Math.abs(timeOf(right.at) - timeOf(message.at)))[0]
        }
        if (previous) used.add(previous.id)
        const readAt = message.readAt ?? previous?.readAt
          ?? (message.role === 'user' && incoming.some(entry => entry.role === 'assistant'
            && (entry.id === `reply-${message.id}` || entry.id === `instant-${message.id}`)) ? message.at : undefined)
        return {
          ...previous,
          ...message,
          streaming: message.streaming === true,
          ...(message.role === 'user' ? {
            readAt,
            accepted: readAt != null || previous?.accepted === true || message.accepted === true,
            pending: readAt != null ? false : previous?.pending === true && message.pending !== false,
          } : {}),
        }
      })
      for (const message of current) {
        const recentAccepted = message.role === 'user' && message.accepted === true && now - timeOf(message.at) < 300_000
        if ((message.pending || message.streaming || recentAccepted) && !used.has(message.id)
          && !merged.some(entry => entry.id === message.id)) merged.push(message)
      }
      return merged
    }

    /** Drop one key from a busy-map without touching the rest. */
    function omitKey(map, key) {
      const next = { ...(map ?? {}) }
      delete next[key]
      return next
    }

    /** Add or update a tool chip on the streaming assistant message. */
    function upsertTool(messages, id, tool) {
      return messages.map(message => {
        if (message.id !== id) return message
        const tools = Array.isArray(message.tools) ? message.tools.slice() : []
        const index = tools.findIndex(entry => entry.callId === tool.callId)
        if (index >= 0) tools[index] = { ...tools[index], ...tool }
        else tools.push(tool)
        return { ...message, tools }
      })
    }

    /** The streaming assistant row, created on first use. */
    function assistantRow(model, at) {
      if (model.currentId && model.messages.some(message => message.id === model.currentId)) {
        return { model, id: model.currentId }
      }
      localSeq += 1
      const id = `assistant-local-${localSeq}`
      const row = { id, role: 'assistant', text: '', reasoning: '', tools: [], at: at ?? Date.now(), streaming: true }
      return { model: { ...model, messages: [...model.messages, row], currentId: id }, id }
    }

    /**
     * Fold one session event into the model, mirroring what the console page
     * does with the same frames.
     */
    function applySessionEvent(model, event) {
      if (!event || typeof event !== 'object') return model
      const data = event.data && typeof event.data === 'object' ? event.data : {}
      switch (event.type) {
        case 'turn/start':
        case 'step/start':
          return { ...model, typing: true }
        case 'turn/end': {
          let next = { ...model, typing: false, canceling: false }
          if (next.messages.some(message => message.pending)) {
            next = {
              ...next,
              messages: next.messages.map(message => message.pending ? { ...message, pending: false, accepted: true } : message),
            }
          }
          if (next.currentId) {
            next = { ...next, messages: patchMessage(next.messages, next.currentId, { streaming: false }), currentId: null }
          }
          return next
        }
        case 'user/message': {
          if (data.source && data.source.kind && data.source.kind !== 'user') return model
          const text = contentText(data.content).trim()
          if (!text) return model
          const pendingIndex = model.messages.findIndex(message => message.role === 'user' && message.pending && message.text.trim() === text)
          if (pendingIndex >= 0) {
            const messages = model.messages.slice()
            messages[pendingIndex] = { ...messages[pendingIndex], pending: false, accepted: true, at: event.time ?? messages[pendingIndex].at }
            return { ...model, messages, typing: true }
          }
          // The accepted frame and the host event can race; if this exact user
          // turn was already settled moments ago, fold instead of duplicating.
          const tail = model.messages[model.messages.length - 1]
          if (tail && tail.role === 'user' && tail.text.trim() === text && Math.abs((event.time ?? Date.now()) - tail.at) < 5000) {
            return { ...model, messages: patchMessage(model.messages, tail.id, { accepted: true }), typing: true }
          }
          localSeq += 1
          const row = { id: `user-${localSeq}`, role: 'user', text, at: event.time ?? Date.now(), accepted: true }
          return { ...model, messages: [...model.messages, row], typing: true }
        }
        case 'assistant/message': {
          const finalText = contentText(data.message?.content)
          const reasoning = contentText((data.message?.content ?? []).filter(part => part && part.type === 'reasoning'))
          let next = model
          const created = assistantRow(next, event.time)
          next = created.model
          const id = created.id
          const patch = { streaming: false }
          if (finalText) patch.text = finalText
          if (reasoning) patch.reasoning = reasoning
          if (data.interrupted === true) patch.interrupted = true
          next = { ...next, messages: patchMessage(next.messages, id, patch), currentId: null }
          const calls = Array.isArray(data.message?.content)
            ? data.message.content.filter(part => part && part.type === 'tool-call')
            : []
          for (const entry of calls) {
            next = { ...next, messages: upsertTool(next.messages, id, {
              callId: entry.id ?? entry.callId,
              name: entry.name ?? 'tool',
              status: 'ok',
              arguments: entry.arguments,
            }) }
          }
          return next
        }
        case 'tool/call': {
          const created = assistantRow(model, event.time)
          const next = { ...created.model, typing: true }
          return { ...next, messages: upsertTool(next.messages, created.id, {
            callId: data.callId,
            name: data.name ?? 'tool',
            status: 'running',
            arguments: data.arguments,
          }) }
        }
        case 'tool/result': {
          const callId = data.callId ?? data.message?.toolCallId ?? data.message?.source?.callId
          if (!callId) return model
          return {
            ...model,
            messages: model.messages.map(message => {
              if (!Array.isArray(message.tools) || !message.tools.some(tool => tool.callId === callId)) return message
              return {
                ...message,
                tools: message.tools.map(tool => (tool.callId === callId
                  ? { ...tool, status: data.message?.isError ? 'err' : 'ok' }
                  : tool)),
              }
            }),
          }
        }
        default:
          return model
      }
    }

    /** Fold one assistant streaming frame into the model. */
    function applyAssistantFrame(model, frame) {
      if (!frame || typeof frame !== 'object') return model
      if (frame.type === 'start') {
        const created = assistantRow(model, Date.now())
        return { ...created.model, typing: true }
      }
      if (frame.type === 'chunk' && frame.chunk) {
        const created = assistantRow(model, Date.now())
        const id = created.id
        const current = created.model.messages.find(message => message.id === id) ?? {}
        if (frame.chunk.type === 'text-delta' && typeof frame.chunk.text === 'string') {
          return { ...created.model, messages: patchMessage(created.model.messages, id, { text: `${current.text ?? ''}${frame.chunk.text}` }) }
        }
        if (frame.chunk.type === 'reasoning-delta' && typeof frame.chunk.text === 'string') {
          return { ...created.model, messages: patchMessage(created.model.messages, id, { reasoning: `${current.reasoning ?? ''}${frame.chunk.text}` }) }
        }
        return created.model
      }
      if (frame.type === 'end' && model.currentId) {
        return {
          ...model,
          messages: patchMessage(model.messages, model.currentId, { streaming: false }),
          currentId: null,
          typing: false,
        }
      }
      return model
    }

    /** Fold one console frame into the model. */
    function applyFrame(model, frame) {
      if (!frame || typeof frame !== 'object') return model
      switch (frame.type) {
        case 'hello':
          return { ...model, sessionId: frame.sessionId ?? model.sessionId, capabilities: frame.capabilities ?? model.capabilities }
        case 'session':
          if (!frame.sessionId || frame.sessionId === model.sessionId) return model
          return {
            ...model,
            sessionId: frame.sessionId,
            messages: [],
            approvals: [],
            runs: [],
            goals: [],
            workbench: null,
            workbenchError: '',
            inboxOpen: false,
            artifacts: [],
            artifactsError: '',
            automation: null,
            automationError: '',
            more: initialMore(),
            selectedGoalId: null,
            workerSession: null,
            reply: null,
            approvalBusy: {},
            currentId: null,
            typing: false,
            canceling: false,
            detail: null,
            detailBusy: false,
            detailError: '',
            detailTarget: null,
            preview: null,
            previewText: '',
            previewBusy: false,
          }
        case 'stream.snapshot': {
          let next = { ...model, messages: [], currentId: null }
          if (frame.header?.id) next.sessionId = frame.header.id
          for (const record of Array.isArray(frame.records) ? frame.records : []) {
            if (record?.type === 'event' && record.event) next = applySessionEvent(next, record.event)
          }
          return next
        }
        case 'session.event':
          return applySessionEvent(model, frame.event)
        case 'assistant.frame':
          return applyAssistantFrame(model, frame.frame)
        case 'accepted': {
          // Do not settle the pending row here: the host still emits the
          // authoritative user/message event, and settling early makes that
          // event append a second copy. Just mark it confirmed.
          const index = model.messages.findIndex(message => message.role === 'user' && message.pending && message.text.trim() === String(frame.text ?? '').trim())
          if (index < 0) return model
          return { ...model, messages: patchMessage(model.messages, model.messages[index].id, { accepted: true }) }
        }
        case 'approval': {
          const approval = frame.approval
          if (frame.action === 'asked' && approval?.id) {
            const others = model.approvals.filter(entry => entry.id !== approval.id)
            return { ...model, approvals: [...others, approval] }
          }
          if (frame.action === 'expired' && frame.id) {
            // The card must not vanish silently: the tool call it guarded is
            // already cancelled, and the user should know why.
            return {
              ...model,
              approvals: model.approvals.filter(entry => entry.id !== frame.id),
              toast: { kind: 'err', text: '这个审批已超时，工具调用已取消' },
            }
          }
          if (frame.id) {
            return { ...model, approvals: model.approvals.filter(entry => entry.id !== frame.id) }
          }
          return model
        }
        case 'runs': {
          if (frame.sessionId && model.sessionId && frame.sessionId !== model.sessionId) return model
          const runs = Array.isArray(frame.runs) ? frame.runs : []
          const goals = Array.isArray(frame.goals) ? frame.goals : []
          const update = model.detail ? runs.find(run => run.id === model.detail.id) : null
          const sameReport = update?.reportTruncated && model.detail?.report?.startsWith(update.report)
          const detail = update ? { ...update, report: sameReport ? model.detail.report : update.report } : model.detail
          return { ...model, runs, goals, detail }
        }
        default:
          return model
      }
    }

    function IconButton({ icon, label, onClick, ...props }) {
      const fallback = { plus: '+', clock: '◷', close: '×', back: '←' }
      return h('button', {
        ...props, type: 'button', className: 'dsa-iconbtn', title: label, 'aria-label': label, onClick,
      }, isComponent(ICONS[icon]) ? h(Icon, { of: icon, size: 16 })
        : h('span', { 'aria-hidden': true }, fallback[icon]))
    }

    function Header({ railOpen, onToggle }) {
      return h('header', { className: 'dsa-header' },
        h('div', { className: 'dsa-header-actions' },
          h('button', {
            type: 'button', className: 'dsa-header-action', 'aria-expanded': railOpen,
            'aria-controls': railOpen ? 'dsa-workbench' : undefined,
            'aria-label': '侧栏', title: '侧栏', onClick: onToggle,
          }, h(Icon, { of: 'panel', size: 16 }))))
    }

    function UserMessage(props) {
      const pending = props.message.pending === true
      const read = !pending && (props.message.readAt != null || props.message.accepted === true)
      return h('div', { className: 'dsa-user', style: pending ? { opacity: 0.6 } : undefined },
        UserMessageBubble
          ? h(UserMessageBubble, { className: pending ? 'dsa-bubble-pending' : undefined }, props.message.text)
          : h('div', { className: 'dsa-bubble', 'data-pending': pending ? 'true' : 'false' }, props.message.text),
        read ? h('div', { className: 'dsa-read-receipt', role: 'status' }, '已读') : null)
    }

    const TOOL_LABELS = {
      read_file: '读取文件', write_file: '写入文件', edit_file: '修改文件', apply_patch: '应用修改',
      glob: '查找文件', grep: '搜索内容', bash: '执行命令', shell: '执行命令', 'shell.execute': '执行命令',
      pwsh: '执行命令', terminal: '执行命令', web_search: '搜索网页', fetch: '读取网页',
      browser_open: '打开网页', superagent_start: '启动任务', superagent_list: '查看任务',
      superagent_status: '查看进度', superagent_answer: '回答问题', superagent_followup: '补充要求',
    }
    const toolDisplayName = name => TOOL_LABELS[String(name ?? '').toLowerCase()] || String(name ?? '工具')

    /** One host process row (reasoning or tool call) with its own disclosure. */
    function ProcessRow(props) {
      const [open, setOpen] = react.useState(false)
      const toggle = react.useCallback(() => setOpen(value => !value), [])
      const body = props.body
      const row = DisclosureRow
        ? h(DisclosureRow, {
          icon: h(Icon, { of: props.icon, size: 16 }),
          title: props.title,
          open,
          expandable: Boolean(body),
          expandOnRowClick: true,
          onToggle: toggle,
          running: props.running === true,
        }, body)
        : h('div', { className: 'dsa-proc' },
          h('button', {
            type: 'button', className: 'dsa-rowitem', 'aria-expanded': open, disabled: !body,
            onClick: toggle,
          }, h(Icon, { of: props.icon, size: 16 }), h('span', { className: 'dsa-rowtitle' }, props.title)),
          open && body ? body : null)
      return row
    }

    const RECEIPT_LABELS = {
      registered: '已登记', accepted: '已验收', 'action-required': '需要你决定',
    }
    const isTaskReceiptText = text => /^(?:已接下(?:这项|该)?任务|已登记|已创建(?:自动化|定时任务)|已收到.*任务)/u.test(String(text ?? '').trim())
      || /我会在后台推进/u.test(String(text ?? ''))

    function inlineMarkdownNodes(value) {
      const source = String(value ?? '')
      const pattern = /\[([^\]]+)\]\s*\(\s*(https?:\/\/[^\s)]+)\s*\)|<(https?:\/\/[^>]+)>|(https?:\/\/[^\s<]+)|(\*\*[^*]+\*\*|__[^_]+__)|(`[^`]+`)/g
      const nodes = []
      const pushPlain = text => {
        text.split('\n').forEach((part, partIndex) => {
          if (partIndex) nodes.push(h('br', { key: `br-${nodes.length}` }))
          if (part) nodes.push(part)
        })
      }
      let cursor = 0
      let match
      while ((match = pattern.exec(source))) {
        if (match.index > cursor) pushPlain(source.slice(cursor, match.index))
        const [, label, markdownUrl, autoUrl, bareUrl, bold, code] = match
        if (label && markdownUrl) {
          nodes.push(h('a', { key: `link-${match.index}`, className: 'dsa-md-link', href: markdownUrl,
            target: '_blank', rel: 'noreferrer noopener' }, inlineMarkdownNodes(label)))
        } else if (autoUrl || bareUrl) {
          let url = autoUrl || bareUrl
          let trailing = ''
          while (/[.,;:!?，。；！？、）】》]$/u.test(url)) {
            trailing = url.slice(-1) + trailing
            url = url.slice(0, -1)
          }
          nodes.push(h('a', { key: `link-${match.index}`, className: 'dsa-md-link', href: url,
            target: '_blank', rel: 'noreferrer noopener' }, url))
          if (trailing) nodes.push(trailing)
        } else if (bold) {
          nodes.push(h('strong', { key: `bold-${match.index}` }, inlineMarkdownNodes(bold.slice(2, -2))))
        } else if (code) {
          nodes.push(h('code', { key: `code-${match.index}`, className: 'dsa-md-inline-code' }, code.slice(1, -1)))
        }
        cursor = pattern.lastIndex
      }
      if (!nodes.length && !source.includes('\n')) return source
      if (cursor < source.length) pushPlain(source.slice(cursor))
      return nodes
    }

    function markdownBlocks(value) {
      const lines = String(value ?? '').replace(/\r\n?/g, '\n').split('\n')
      const blocks = []
      const startsBlock = line => /^\s*(?:```|#{1,6}\s|[-*+]\s|\d+[.)]\s|>)/u.test(line)
      let index = 0
      while (index < lines.length) {
        const line = lines[index]
        if (!line.trim()) {
          index += 1
          continue
        }
        const fence = line.match(/^\s*```([^\s`]*)/u)
        if (fence) {
          const code = []
          index += 1
          while (index < lines.length && !/^\s*```/u.test(lines[index])) code.push(lines[index++])
          if (index < lines.length) index += 1
          blocks.push(h('div', { key: `code-${index}`, className: 'dsa-md-code-block' }, CodeBlock
            ? h(CodeBlock, { code: code.join('\n'), lang: fence[1] || 'text', copyLabel: '复制', copiedLabel: '已复制',
              toolbarLabels: { codeLabel: '代码', wrapLabel: '换行', unwrapLabel: '取消换行' }, showHeader: false })
            : h('pre', null, code.join('\n'))))
          continue
        }
        const heading = line.match(/^\s*(#{1,6})\s+(.+)$/u)
        if (heading) {
          const level = Math.min(4, Math.max(2, heading[1].length))
          blocks.push(h(`h${level}`, { key: `heading-${index}`, className: 'dsa-md-heading' }, inlineMarkdownNodes(heading[2])))
          index += 1
          continue
        }
        if (/^\s*(?:[-*+]|\d+[.)])\s+/u.test(line)) {
          const ordered = /^\s*\d+[.)]\s+/u.test(line)
          const items = []
          while (index < lines.length && /^\s*(?:[-*+]|\d+[.)])\s+/u.test(lines[index])) {
            const item = lines[index].replace(/^\s*(?:[-*+]|\d+[.)])\s+/u, '')
            items.push(h('li', { key: `item-${index}` }, inlineMarkdownNodes(item)))
            index += 1
          }
          blocks.push(h(ordered ? 'ol' : 'ul', { key: `list-${index}`, className: 'dsa-md-list' }, items))
          continue
        }
        if (/^\s*>/u.test(line)) {
          const quote = []
          while (index < lines.length && /^\s*>/u.test(lines[index])) quote.push(lines[index++].replace(/^\s*>\s?/u, ''))
          blocks.push(h('blockquote', { key: `quote-${index}`, className: 'dsa-md-quote' }, markdownBlocks(quote.join('\n'))))
          continue
        }
        const paragraph = []
        while (index < lines.length && lines[index].trim() && !startsBlock(lines[index])) paragraph.push(lines[index++])
        if (!paragraph.length) paragraph.push(lines[index++])
        const inline = inlineMarkdownNodes(paragraph.join('\n'))
        const children = Array.isArray(inline) ? inline : [inline]
        blocks.push(h('p', { key: `paragraph-${index}`, className: 'dsa-md-paragraph' }, children))
      }
      return blocks
    }

    function MarkdownContent({ text }) {
      const blocks = markdownBlocks(text)
      return blocks.length ? h('div', { className: 'dsa-md-content' }, blocks) : null
    }

    function AssistantMessage({ message, suppressText = false, suppressReceipt = false }) {
      const tools = Array.isArray(message.tools) ? message.tools : []
      const children = []
      const processRows = []
      if (message.reasoning) {
        processRows.push(h(ProcessRow, {
          key: 'reasoning',
          icon: 'think',
          title: '思考',
          running: message.streaming === true,
          body: h('div', { className: 'dsa-proc-body' }, message.reasoning),
        }))
      }
      if (tools.length > 0) {
        processRows.push(h('div', { key: 'tools', className: 'dsa-proc' }, tools.map((tool, index) => {
          const args = typeof tool.arguments === 'string' && tool.arguments ? tool.arguments : ''
          const displayName = toolDisplayName(tool.name)
          const repeated = tools.filter(entry => toolDisplayName(entry.name) === displayName).length > 1
          const title = repeated ? `${displayName} ${tools.slice(0, index + 1).filter(entry => toolDisplayName(entry.name) === displayName).length}` : displayName
          const body = args
            ? (CodeBlock
              ? h('div', { className: 'dsa-proc-code' }, h(CodeBlock, {
                code: args,
                lang: 'json',
                copyLabel: '复制',
                copiedLabel: '已复制',
                toolbarLabels: { codeLabel: '参数', wrapLabel: '换行', unwrapLabel: '取消换行' },
                showHeader: false,
              }))
              : h('div', { className: 'dsa-proc-body' }, args))
            : displayName !== tool.name ? h('div', { className: 'dsa-proc-body' }, tool.name) : null
          return h(ProcessRow, {
            key: tool.callId ?? `${tool.name}:${index}`,
            icon: tool.status === 'err' ? 'question' : 'code',
            title,
            running: tool.status === 'running',
            body,
          })
        })))
      }
      if (processRows.length) children.push(h('details', { key: 'process', className: 'dsa-process-details' },
        h('summary', null, '查看过程'), h('div', { className: 'dsa-process-body' }, processRows)))
      if (message.text && !suppressText) {
        const node = h(MarkdownContent, { text: message.text })
        children.push(h('div', { key: 'text', className: 'dsa-assistant-bubble' },
          MarkdownBoundary ? h(MarkdownBoundary, { messageId: message.id, text: message.text }, node) : node))
      }
      if (message.interrupted) {
        children.push(Tag
          ? h(Tag, { key: 'interrupted', tone: 'neutral' }, '已中断')
          : h('div', { key: 'interrupted', className: 'dsa-hint' }, '已中断'))
      }
      const statusRows = messageStatusRows(message)
      if (statusRows.length) children.push(h('div', { key: 'message-status', className: 'dsa-message-status' },
        statusRows.map((row, index) => h('div', { key: `${row.key}:${index}`, 'data-kind': row.key },
          h('strong', null, row.label), h('span', null, row.value)))))
      // Task receipts describe registration, acceptance or a pending decision.
      // User-message read receipts live on the user row instead.
      const receipt = RECEIPT_LABELS[message.receipt]
      if (receipt && !suppressReceipt) {
        children.push(Tag
          ? h(Tag, { key: 'receipt', tone: message.receipt === 'action-required' ? 'warning' : 'neutral' }, receipt)
          : h('div', { key: 'receipt', className: 'dsa-hint' }, receipt))
      }
      if (!children.length) return null
      return h('div', { className: 'dsa-assistant' }, children)
    }

    function TaskReceiptCard({ message, task, targetCount = 1, targetTasks = [], onOpen, onOpenTarget }) {
      const phaseReceipt = Boolean(message.phaseId && message.runId)
      const ordinal = phaseReceipt ? phaseOrdinal(task, message.phaseId) : null
      const fullTitle = phaseReceipt ? (ordinal ? `第 ${ordinal} 步执行记录` : '阶段执行记录')
        : task ? cleanRunTitle(task) : '查看任务'
      const title = fullTitle.length > 56 ? `${fullTitle.slice(0, 56)}…` : fullTitle
      const receipt = task ? null : RECEIPT_LABELS[message.receipt]
      const receiptText = userFacingText(message.text, 120)
      const promptLike = /请只在|实际调用|不要修改|这是一个|操作：/u.test(receiptText)
      const showText = Boolean(receiptText) && !isTaskReceiptText(receiptText) && !promptLike
        && (!task || receiptText !== cleanRunTitle(task))
      const completed = task?.phases?.filter(phase => phase.status === 'completed').length ?? 0
      const progress = task?.phases?.length ? `${completed}/${task.phases.length}` : null
      const showProgress = task && progress && !TERMINAL.has(task.status)
      const targetButtons = targetTasks.map((item, index) => h('button', {
        key: item.id, type: 'button', className: 'dsa-linkbtn',
        onClick: () => index === 0 ? onOpen() : onOpenTarget?.(item.id),
      }, cleanRunTitle(item)))
      const targets = targetCount > 1 ? h('details', { className: 'dsa-receipt-targets' },
        h('summary', null, `查看全部 ${targetCount} 个相关任务`),
        h('div', null, targetButtons)) : null
      return h('div', { className: 'dsa-task-receipt dsa-task-receipt-card', 'data-receipt': message.receipt ?? undefined },
        h('button', {
          type: 'button', className: 'dsa-task-receipt-main',
          title: phaseReceipt ? '打开阶段执行证据' : task ? cleanRunTitle(task) : undefined,
          'data-receipt': message.receipt ?? undefined, onClick: onOpen,
        }, h('span', { className: 'dsa-receipt-icon' }, h(Icon, { of: 'checklist', size: 17 })),
        h('span', { className: 'dsa-receipt-copy' },
          h('span', { className: 'dsa-receipt-heading' }, h('strong', null, title)),
            receipt ? h('span', { className: 'dsa-receipt-badge' }, receipt) : null,
          showText ? h('span', { className: 'dsa-receipt-text' }, receiptText) : null,
          task ? h('span', { className: 'dsa-receipt-meta' },
            h(TaskStatus, { task }),
            showProgress ? h('span', null, `已完成 ${progress} 阶段`) : null) : null),
        h(Icon, { of: 'right', size: 14 })), targets)
    }

    function dispatchItemsFor(message, task, tasks) {
      const targetIds = [...new Set(message.taskIds ?? (message.taskId ? [message.taskId] : []))]
      if (targetIds.length > 1) return targetIds.map(id => tasks.get(id)).filter(Boolean)
        .map(item => ({ ...item, background: true, kind: 'task', kindLabel: '任务', parentTitle: '' }))
      const workers = (task?.subtasks ?? []).filter(item => item.childId)
      const uniqueWorkers = [...new Map(workers.map(item => [item.childId, item])).values()]
      if (uniqueWorkers.length > 1) return uniqueWorkers.map(item => ({
        ...item, id: item.childId, runId: task.id, title: item.title || item.goal || '后台会话', background: true,
        kind: 'worker', kindLabel: '子会话', parentTitle: cleanRunTitle(task),
      }))
      const phases = (task?.phases ?? []).filter(item => item.runId)
      const uniquePhases = [...new Map(phases.map(item => [item.runId, item])).values()]
      if (uniquePhases.length > 1) return uniquePhases.map(item => ({
        ...item, id: item.runId, runId: item.runId, background: true,
        kind: 'phase', kindLabel: '阶段', parentTitle: cleanRunTitle(task),
      }))
      return []
    }

    function DispatchStrip({ items, onOpen }) {
      const keys = event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        const cards = [...event.currentTarget.querySelectorAll('.dsa-dispatch-card')]
        const index = cards.indexOf(document.activeElement)
        if (index < 0) return
        event.preventDefault()
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? cards.length - 1
          : event.key === 'ArrowRight' ? Math.min(cards.length - 1, index + 1) : Math.max(0, index - 1)
        cards[next]?.focus?.()
        cards[next]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      }
      return h('div', { className: 'dsa-dispatch-strip', role: 'list', 'aria-label': '派出的会话', onKeyDown: keys },
        items.map(item => {
          const title = cleanRunTitle(item)
          const elapsed = formatElapsed(item)
          return h('div', { key: item.id, role: 'listitem' }, h('button', {
            type: 'button', className: 'dsa-dispatch-card', 'data-status': item.status,
            'aria-label': `打开${item.kindLabel ?? '会话'} ${title}`, onClick: () => onOpen(item),
          }, h('span', { className: 'dsa-dispatch-orb', 'aria-hidden': true }),
            h('span', { className: 'dsa-dispatch-copy' },
              h('span', { className: 'dsa-dispatch-title' }, h('strong', null, title),
                item.kindLabel ? h('span', { className: 'dsa-dispatch-badge' }, item.kindLabel) : null),
              item.parentTitle ? h('span', { className: 'dsa-dispatch-meta' }, item.parentTitle) : null,
              h('span', { className: 'dsa-dispatch-meta' }, `${friendlyStatus(item.status)}${elapsed ? ` · ${elapsed}` : ''}`)),
            h(Icon, { of: 'right', size: 14 })))
        }))
    }

    function Transcript(props) {
      const tasks = new Map([...(props.model.focusedBench?.goals ?? []), ...(props.model.focusedBench?.runs ?? []),
        ...(props.model.workbench?.goals ?? []), ...(props.model.workbench?.runs ?? [])].map(task => [task.id, task]))
      const goalTasks = [...(props.model.focusedBench?.goals ?? []), ...(props.model.workbench?.goals ?? [])]
      const currentTaskId = props.model.selectedGoalId ?? props.model.detail?.id
        ?? goalTasks.sort((left, right) => taskRank(left) - taskRank(right)
          || (Date.parse(right.createdAt) || 0) - (Date.parse(left.createdAt) || 0))[0]?.id
        ?? [...tasks.values()].sort((left, right) => taskRank(left) - taskRank(right)
          || (Date.parse(right.createdAt) || 0) - (Date.parse(left.createdAt) || 0))[0]?.id
      const primaryCard = new Map()
      for (const message of props.model.messages) {
        if (message.role !== 'assistant') continue
        const targets = [...new Set(message.taskIds ?? (message.taskId ? [message.taskId] : []))]
        for (const targetId of targets) {
          const current = primaryCard.get(targetId)
          if (!current || (current.phaseId && !message.phaseId)) primaryCard.set(targetId, message)
        }
      }
      const rows = props.model.messages.map(message => {
        const targets = message.role === 'assistant' ? [...new Set(message.taskIds ?? (message.taskId ? [message.taskId] : []))] : []
        const targetId = targets[0] ?? null
        const task = targetId ? tasks.get(targetId) : null
        const targetTasks = targets.map(id => tasks.get(id)).filter(Boolean)
        const phaseReceipt = Boolean(message.phaseId && message.runId)
        const cardPrimary = Boolean(targetId && primaryCard.get(targetId) === message)
        const duplicatePhase = Boolean(phaseReceipt && targetId && !cardPrimary)
        const hasCard = Boolean(props.onTask && cardPrimary && (targetId === currentTaskId || targets.length > 1))
        const dispatchItems = hasCard ? dispatchItemsFor(message, task, tasks) : []
        const hasDispatch = dispatchItems.length > 1
        const receiptText = userFacingText(message.text, 120)
        const hideDispatchText = isTaskReceiptText(receiptText) || /请只在|实际调用|不要修改|这是一个|操作：/u.test(receiptText)
        const openTask = id => {
          if (message.choiceFor && props.onChoose) return props.onChoose(message.choiceFor, id ?? targetId)
          if (phaseReceipt && props.onReceipt) return props.onReceipt(message)
          return props.onTask(id ?? targetId)
        }
        const openDispatch = item => {
          if (message.choiceFor && props.onChoose) return props.onChoose(message.choiceFor, item.id)
          if (item.childId && props.onWorker) return props.onWorker(item.runId, item.childId)
          return openTask(item.id)
        }
        return h('div', { key: message.id, className: 'dsa-msg' },
          message.role === 'user'
            ? h(UserMessage, { message })
            : duplicatePhase ? null : h(AssistantMessage, { message, suppressText: hasCard && (!hasDispatch || hideDispatchText), suppressReceipt: hasCard }),
          hasDispatch ? h(DispatchStrip, { items: dispatchItems, onOpen: openDispatch })
            : hasCard ? h(TaskReceiptCard, { message, task, targetCount: targets.length, targetTasks,
              onOpen: () => openTask(), onOpenTarget: openTask }) : null,
          !hasCard && !duplicatePhase && props.onReply && message.text && !message.streaming && !message.pending ? h('button', {
            type: 'button', className: 'dsa-linkbtn dsa-reply', onClick: () => props.onReply?.(message),
            'aria-label': '回复这条消息', title: '回复这条消息',
          }, '↩ 回复') : null)
      })
      if (props.model.typing) {
        rows.push(h('div', { key: 'typing', className: 'dsa-typing' },
          StateDot ? h(StateDot, { state: 'ongoing', size: 10 }) : null,
          TextShimmer ? h(TextShimmer, { active: true }, '正在处理消息…') : '正在处理消息…'))
      }
      return h('div', {
        className: 'dsa-scroll',
        ref: props.scrollRef,
        role: 'log',
        'aria-live': 'polite',
        'aria-label': '对话',
      }, h('div', { className: 'dsa-flow' }, rows))
    }

    function Approvals(props) {
      if (!props.approvals.length) return null
      return h('div', { className: 'dsa-approvals' }, props.approvals.map(entry => {
        const busy = props.busy?.[entry.id] === true
        const risk = approvalRiskView(entry)
        return h('div', {
          key: entry.id,
          className: 'dsa-approval',
          'aria-busy': busy ? 'true' : undefined,
        },
        h('div', { className: 'dsa-approval-bar' },
          StateDot ? h(StateDot, { state: 'warning', size: 10 }) : null,
          h('span', null, '等待你的批准')),
        h('div', { className: 'dsa-approval-main' },
          h('div', { className: 'dsa-approval-title' }, '工具操作待批准'),
          h('div', { className: 'dsa-approval-risk' },
            h('div', null, h('strong', null, '影响'), h('span', null, risk.impact)),
            h('div', null, h('strong', null, '建议'), h('span', null, risk.recommendation))),
          h('details', { className: 'dsa-approval-details' },
            h('summary', null, '技术详情'),
            h('dl', null, risk.details.map(([label, value]) => h('div', { key: label },
              h('dt', null, label), h('dd', null, value))))),
          h('div', { className: 'dsa-approval-actions' },
            [['reject', '拒绝', 'outline'], ['allow', '允许一次', 'primary'], ['allow-tool', '本会话都放行', 'outline']]
              .filter(([decision]) => decision !== 'allow-tool' || entry.ownerSessionId === props.sessionId)
              .map(([decision, label, variant]) => (Button
                ? h(Button, {
                  key: decision,
                  variant,
                  size: 'sm',
                  disabled: busy,
                  onClick: () => props.onDecide(entry.id, decision),
                }, label)
                : h('button', {
                  key: decision,
                  type: 'button',
                  className: 'dsa-chip',
                  disabled: busy,
                  onClick: () => props.onDecide(entry.id, decision),
                }, label))))))
      }))
    }

    function Composer(props) {
      const { disabled, onSend } = props
      const [text, setText] = react.useState('')
      const [insertHint, setInsertHint] = react.useState('')
      const [dragging, setDragging] = react.useState(false)
      const [voiceState, setVoiceState] = react.useState('idle')
      const [voiceHint, setVoiceHint] = react.useState('')
      const [toolsOpen, setToolsOpen] = react.useState(false)
      const areaRef = react.useRef(null)
      const fileRef = react.useRef(null)
      const toolsRef = react.useRef(null)
      const toolsButtonRef = react.useRef(null)
      const voiceRef = react.useRef(null)
      const voicePointer = react.useRef(false)
      const dragDepth = react.useRef(0)
      const uploadChain = react.useRef(Promise.resolve())
      const pasteSeq = react.useRef(0)
      const scoped = props.model.reply?.taskId
      const sending = props.model.sending === true
      const sendLabel = sending ? '停止等待发送结果' : '发送给超级智能体'
      if (!voiceRef.current) {
        voiceRef.current = createVoiceRecorder({
          onState: setVoiceState,
          onTranscript: text => {
            setText(current => current ? `${current}${/\s$/.test(current) ? '' : ' '}${text}` : text)
            setVoiceHint('转写完成，可编辑后发送')
            areaRef.current?.focus?.()
          },
          onError: error => setVoiceHint(voiceErrorMessage(error)),
        })
      }

      react.useEffect(() => () => voiceRef.current?.dispose(), [])
      react.useEffect(() => {
        if (!toolsOpen || typeof document === 'undefined') return undefined
        const outside = event => {
          if (!toolsRef.current?.contains(event.target)) setToolsOpen(false)
        }
        const escape = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          setToolsOpen(false)
          toolsButtonRef.current?.focus?.()
        }
        document.addEventListener('pointerdown', outside)
        document.addEventListener('keydown', escape, true)
        toolsRef.current?.querySelector('button:not(:disabled)')?.focus?.()
        return () => {
          document.removeEventListener('pointerdown', outside)
          document.removeEventListener('keydown', escape, true)
        }
      }, [toolsOpen])
      react.useEffect(() => {
        if (props.workspaceOpen) setToolsOpen(false)
      }, [props.workspaceOpen])
      const voiceLabel = voiceState === 'idle' ? '语音输入'
        : voiceState === 'transcribing' ? '取消语音输入' : voiceState === 'requesting' ? '取消麦克风请求' : '停止录音'
      const beginVoice = () => {
        if (disabled) return
        setVoiceHint('')
        const voice = voiceRef.current
        if (!voice) return
        const operation = voice.state === 'idle' ? voice.start()
          : voice.state === 'requesting' || voice.state === 'transcribing' ? Promise.resolve(voice.cancel()) : null
        return operation?.catch(() => {})
      }
      const endVoice = () => {
        const voice = voiceRef.current
        if (voice?.state === 'recording') return voice.stop().catch(() => {})
        if (voice?.state === 'requesting' || voice?.state === 'transcribing') return voice.cancel()
      }
      const voiceControl = () => h('button', {
        type: 'button', className: 'dsa-add',
        'data-voice': voiceState !== 'idle' ? 'true' : undefined,
        'aria-label': voiceLabel, 'aria-pressed': voiceState !== 'idle', disabled: disabled || sending,
        onPointerDown: event => {
          if (event.button !== 0) return
          event.preventDefault()
          voicePointer.current = true
          event.currentTarget.setPointerCapture?.(event.pointerId)
          return beginVoice()
        },
        onPointerUp: event => {
          if (!voicePointer.current) return
          voicePointer.current = false
          event.currentTarget.releasePointerCapture?.(event.pointerId)
          return endVoice()
        },
        onPointerCancel: () => {
          voicePointer.current = false
          voiceRef.current?.cancel()
        },
        onClick: event => {
          if (!event || event.detail !== 0 || voicePointer.current) return
          return voiceState === 'idle' ? beginVoice() : endVoice()
        },
        onKeyDown: event => {
          if (![' ', 'Enter'].includes(event.key) || event.repeat) return
          event.preventDefault()
          beginVoice()
        },
        onKeyUp: event => {
          if (![' ', 'Enter'].includes(event.key)) return
          event.preventDefault()
          endVoice()
        },
      }, voiceState === 'transcribing' ? h('span', { className: 'dsa-spin' })
        : isComponent(ICONS.mic) ? h(Icon, { of: 'mic', size: 16 }) : h('span', { 'aria-hidden': true }, '●'))

      react.useEffect(() => {
        if (props.model.reply) areaRef.current?.focus()
      }, [props.model.reply])

      // An uploaded file lands as a path the user can see and edit before sending.
      react.useEffect(() => {
        if (!props.insert) return
        setText(current => (current ? `${current}\n${props.insert}` : props.insert))
        props.onInserted?.()
      }, [props.insert])

      const pickFile = () => {
        const input = fileRef.current
        if (!input) return
        input.value = ''
        input.click()
      }

      const readUpload = (file, name) => new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve({
          name,
          data: String(reader.result ?? '').replace(/^data:[^,]*,/, ''),
        })
        reader.onerror = () => reject(new Error('文件读不出来'))
        reader.readAsDataURL(file)
      })

      const uploadFiles = files => {
        const list = Array.from(files || []).filter(Boolean)
        // A queued batch belongs to the workspace and callback that accepted
        // the drop, even if the person switches projects before it starts.
        const onUpload = props.onUpload
        const project = props.model.project?.cwd
        const uploadDisabled = disabled || sending || props.uploading === true
        if (list.length === 0 || !onUpload || uploadDisabled) return uploadChain.current
        uploadChain.current = uploadChain.current.then(async () => {
          for (const file of list) {
            const mime = String(file.type || '')
            const mimeExt = {
              'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif',
              'image/webp': '.webp', 'image/svg+xml': '.svg', 'image/bmp': '.bmp',
            }[mime] ?? ''
            const name = file.name || `pasted-${mime.startsWith('image/') ? 'image' : 'file'}-${Date.now()}-${pasteSeq.current++}${mimeExt}`
            try {
              await onUpload(await readUpload(file, name), project)
            } catch (error) {
              await onUpload({ name, data: '', error: error?.message ?? '文件读不出来' }, project)
            }
          }
        })
        return uploadChain.current
      }

      const dragHasFiles = event => {
        const transfer = event.dataTransfer
        if (!transfer) return false
        return transfer.files?.length > 0 || Array.from(transfer.types || []).includes('Files')
      }

      const dragEnter = event => {
        if (!dragHasFiles(event)) return
        event.preventDefault()
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
        dragDepth.current += 1
        setDragging(true)
      }

      const dragOver = event => {
        if (!dragHasFiles(event)) return
        event.preventDefault()
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
      }

      const dragLeave = () => {
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (dragDepth.current === 0) setDragging(false)
      }

      const drop = event => {
        if (!dragHasFiles(event)) return
        event.preventDefault()
        event.stopPropagation()
        dragDepth.current = 0
        setDragging(false)
        uploadFiles(event.dataTransfer?.files)
      }

      const paste = event => {
        const transfer = event.clipboardData
        const files = transfer?.files?.length
          ? transfer.files
          : Array.from(transfer?.items || []).filter(item => item.kind === 'file').map(item => item.getAsFile()).filter(Boolean)
        if (!files.length) return
        event.preventDefault()
        uploadFiles(files)
      }

      const grow = () => {
        const area = areaRef.current
        if (!area) return
        area.style.height = 'auto'
        area.style.height = `${Math.min(area.scrollHeight, 336)}px`
      }

      // The task card hands its command template in here. The user still
      // presses send: a draft or an active quote/follow-up is never replaced.
      const insertCommand = command => {
        if (props.model.reply) {
          setInsertHint(`正在${scoped ? '补充这项任务的要求' : '引用一条消息'}，先点「${scoped ? '取消追加' : '取消引用'}」再插入记录命令`)
          return false
        }
        if (text.trim()) {
          setInsertHint('输入框里已有草稿，已原样保留；发送或清空后再插入记录命令')
          return false
        }
        setText(command)
        setInsertHint('')
        areaRef.current?.focus?.()
        return true
      }
      if (props.apiRef) props.apiRef.current = {
        focus: () => areaRef.current?.focus?.(),
        insert: insertCommand,
        prefill: value => {
          setText(current => current.includes(value) ? current : current ? `${current}\n${value}` : value)
          areaRef.current?.focus?.()
        },
      }

      const submit = async () => {
        if (sending) {
          props.onStopSending?.()
          return
        }
        const value = text.trim()
        if (!value || disabled) return
        if (await onSend(value)) {
          setText(current => current === text ? '' : current)
          setInsertHint('')
          if (areaRef.current) areaRef.current.style.height = 'auto'
        }
      }
      const clearLabel = scoped ? '取消追加' : '取消引用'

      return h('div', {
        className: `dsa-composer${dragging ? ' dragover' : ''}`,
        ref: node => {
          if (props.workspaceRef) props.workspaceRef.current = node
        },
        onDragEnter: dragEnter,
        onDragOver: dragOver,
        onDragLeave: dragLeave,
        onDrop: drop,
      },
        h('div', { className: 'dsa-card' },
          props.model.reply ? (QuotePreview
            ? h(QuotePreview, {
              text: props.model.reply.text,
              removal: { label: clearLabel, onRemove: props.onClearReply },
            })
            : h('div', { className: 'dsa-quote' },
              h('span', null, props.model.reply.text),
              h('button', { type: 'button', className: 'dsa-linkbtn', onClick: props.onClearReply, 'aria-label': clearLabel }, '×'))) : null,
          insertHint ? h('div', { className: 'dsa-hint dsa-composer-hint', role: 'status' }, insertHint) : null,
          dragging ? h('div', { className: 'dsa-hint dsa-composer-hint', role: 'status' }, '松开即可放进当前工作区') : null,
          voiceState !== 'idle' || voiceHint ? h('div', {
            className: 'dsa-voice-status dsa-composer-hint', role: 'status', 'data-state': voiceState,
          }, voiceState === 'requesting' ? '正在请求麦克风权限…'
            : voiceState === 'recording' ? '正在录音，松开结束'
              : voiceState === 'transcribing' ? '正在转写，可取消本次输入' : voiceHint) : null,
          h('textarea', {
            ref: areaRef,
            className: 'dsa-input',
            rows: 1,
            value: text,
            'aria-label': scoped ? '任务补充要求' : '给超级智能体发消息',
            placeholder: scoped ? '补充这项任务的要求…' : '给超级智能体发消息…',
            disabled,
            onInput: event => {
              setText(event.target.value)
              if (insertHint) setInsertHint('')
              grow()
            },
            onPaste: paste,
            onKeyDown: event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing) {
                event.preventDefault()
                submit()
              }
            },
          }),
          h('div', { className: 'dsa-row' },
            h('input', {
              ref: fileRef,
              type: 'file',
              multiple: true,
              style: { display: 'none' },
              onChange: event => {
                uploadFiles(event.target.files)
                event.target.value = ''
                areaRef.current?.focus?.()
              },
            }),
            h('div', { className: 'dsa-compose-tools' },
              !scoped && props.model.project?.cwd ? h('button', {
                type: 'button', className: 'dsa-project-chip', 'aria-expanded': props.workspaceOpen,
                'aria-label': `工作区，${props.model.project.name}`, title: props.model.project.cwd, onClick: props.onWorkspace,
              }, h(Icon, { of: 'folder', size: 15 }), h('span', { className: 'dsa-rowtitle' }, props.model.project.name),
              h(Icon, { of: 'down', size: 12 })) : null,
              h('button', {
                ref: toolsButtonRef, type: 'button', className: 'dsa-add', 'aria-label': '更多输入选项',
                disabled: disabled || scoped, title: scoped ? '任务补充模式不支持添加选项' : '更多输入选项',
                'aria-expanded': toolsOpen && !scoped, 'aria-controls': toolsOpen && !scoped ? 'dsa-compose-menu' : undefined,
                onClick: () => {
                  if (scoped) return
                  if (props.workspaceOpen) props.onWorkspace()
                  setToolsOpen(open => !open)
                },
              }, h(Icon, { of: 'plus', size: 16 })),
              toolsOpen && !scoped ? h('div', { id: 'dsa-compose-menu', ref: toolsRef, className: 'dsa-compose-menu', role: 'group', 'aria-label': '更多输入选项' },
                !scoped ? h('button', {
                  type: 'button', className: 'dsa-compose-menu-item', 'aria-label': '添加文件',
                  disabled: disabled || sending || props.uploading === true,
                  onClick: () => { pickFile(); setToolsOpen(false) },
                }, props.uploading ? h('span', { className: 'dsa-spin' }) : h(Icon, { of: 'attach', size: 16 }), h('span', null, '添加文件')) : null,
                !scoped ? h('button', {
                  type: 'button', className: 'dsa-compose-menu-item', 'aria-label': '切换工作区',
                  onClick: () => { setToolsOpen(false); props.onWorkspace(); toolsButtonRef.current?.focus?.() },
                }, h(Icon, { of: 'folder', size: 16 }), h('span', null, '切换工作区')) : null) : null),
            h('div', { className: 'dsa-trailing' },
              tipped(voiceState === 'idle' ? '语音输入，转写文本只插入草稿' : '语音输入中', voiceControl(), 'top'),
              tipped(sendLabel, h('button', {
                  type: 'button',
                  className: 'dsa-send',
                  'aria-label': sendLabel,
                  title: sending ? '仅停止等待；不会撤销已经送达的任务' : sendLabel,
                  disabled: sending ? false : disabled || !text.trim(),
                  onClick: sending ? props.onStopSending : submit,
                }, isComponent(ICONS.stop) ? h(Icon, { of: sending ? 'stop' : 'send', size: 15 })
                  : h('span', { 'aria-hidden': true }, sending ? '■' : '↑')), 'top')))),
        props.workspace)
    }

    function timeValue(...values) {
      for (const value of values) {
        const time = Date.parse(value)
        if (Number.isFinite(time)) return time
      }
      return 0
    }

    function sameLocalDay(value, now) {
      const time = Date.parse(value)
      if (!Number.isFinite(time)) return false
      const date = new Date(time)
      return date.getFullYear() === now.getFullYear()
        && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
    }

    function formatTime(value) {
      const time = Date.parse(value)
      return Number.isFinite(time) ? new Date(time).toLocaleString() : ''
    }

    function formatElapsed(item, now = Date.now()) {
      const time = value => typeof value === 'number' ? value : Date.parse(value) || 0
      const started = time(item.startedAt ?? item.at ?? item.createdAt)
      if (!started) return ''
      const running = ACTIVE_RUN.has(item.status) || item.status === 'running'
      const ended = running ? now : time(item.finishedAt ?? item.completedAt) || now
      const seconds = Math.max(0, Math.floor((ended - started) / 1000))
      if (seconds < 60) return `${seconds}秒`
      return `${Math.floor(seconds / 60)}分${seconds % 60}秒`
    }

    function formatBytes(value) {
      const bytes = Number(value)
      if (!Number.isFinite(bytes) || bytes < 0) return ''
      if (bytes < 1024) return `${bytes} B`
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    }

    function artifactQuery(filters = {}) {
      const from = String(filters.from ?? '')
      const to = String(filters.to ?? '')
      return `q=${encodeURIComponent(String(filters.q ?? ''))}&kind=${encodeURIComponent(String(filters.kind ?? ''))}`
        + `&project=${encodeURIComponent(String(filters.project ?? ''))}`
        + `&from=${encodeURIComponent(from)}&to=${encodeURIComponent(/^\d{4}-\d{2}-\d{2}$/.test(to) ? `${to}T23:59:59.999Z` : to)}&limit=50`
    }

    function artifactKind(item) {
      if (item.kind) return String(item.kind)
      const ext = String(item.href ?? item.path ?? '').toLowerCase().split('.').pop()
      if (['md', 'markdown'].includes(ext)) return 'markdown'
      if (['html', 'htm'].includes(ext)) return 'html'
      if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'image'
      return 'file'
    }

    function artifactKindLabel(kind) {
      return friendlyLabel(kind, { markdown: '文档', html: '网页', image: '图片', file: '文件', json: '数据', code: '代码', pdf: 'PDF' }, '文件')
    }

    function workbenchTasks(model) {
      const bench = model.workbench ?? model
      const goals = new Map((bench.goals ?? []).map(goal => [goal.id, goal]))
      const runs = (bench.runs ?? []).filter(run => !goals.has(run.goalId)
        && !(run.origin?.kind === 'long-goal' && goals.has(run.origin.goalId)))
      return [...goals.values(), ...runs]
    }

    function taskWorkspace(model, task) {
      const owner = task.ownerSessionId ?? task.parentSessionId ?? model.sessionId
      const known = model.workbench?.sessionProjects?.[owner]
      const cwd = known?.cwd ?? (typeof task.project === 'string' ? task.project : task.project?.cwd) ?? null
      return { cwd, name: known?.name ?? task.project?.name ?? cwd ?? '默认工作区' }
    }

    function overviewArtifacts(model) {
      const runs = new Map([...(model.runs ?? []), ...(model.workbench?.runs ?? [])].map(run => [run.id, run]))
      const found = new Map()
      for (const run of runs.values()) {
        for (const item of artifactsOf(run)) {
          const workspace = taskWorkspace(model, run)
          const href = item.href ?? item.path ?? ''
          const descriptor = {
            ...item, id: item.id ?? `${run.id}:${href}`, href, path: item.path ?? href,
            name: artifactDisplayName(item, run),
            runId: item.runId ?? run.id,
            ownerSessionId: item.ownerSessionId ?? run.ownerSessionId ?? run.parentSessionId ?? model.sessionId,
            project: item.project ?? workspace.cwd, goal: item.goal ?? run.goal,
            runStatus: item.runStatus ?? run.status, kind: artifactKind(item),
            at: item.at ?? item.createdAt ?? run.finishedAt ?? run.createdAt,
          }
          found.set(descriptor.id, descriptor)
        }
      }
      for (const item of model.artifacts ?? []) {
        const href = item.href ?? item.path ?? ''
        const descriptor = {
          ...item, href, path: item.path ?? href, kind: artifactKind(item),
          at: item.at ?? item.createdAt ?? item.finishedAt,
        }
        const key = descriptor.id ?? `${descriptor.runId}:${href}`
        descriptor.id = key
        for (const [knownKey, known] of found) {
          if (knownKey === key || (descriptor.runId && known.runId === descriptor.runId && known.href === href)) found.delete(knownKey)
        }
        found.set(key, descriptor)
      }
      return [...found.values()].sort((left, right) => timeValue(right.at, right.finishedAt, right.createdAt)
        - timeValue(left.at, left.finishedAt, left.createdAt))
    }

    /** Local-date dashboard math only: no model request and no clock-hidden randomness. */
    function todaySummary(model, now = new Date()) {
      if (model.workbench?.summary) return model.workbench.summary
      const tasks = workbenchTasks(model)
      const finishedToday = task => sameLocalDay(task.finishedAt, now)
        || (!task.finishedAt && sameLocalDay(task.createdAt, now))
      return {
        added: tasks.filter(task => sameLocalDay(task.createdAt, now)).length,
        active: tasks.filter(task => ACTIVE_RUN.has(task.status) || task.status === 'verifying').length,
        completed: tasks.filter(task => ['completed', 'partial'].includes(task.status) && finishedToday(task)).length,
        failed: tasks.filter(task => ['failed', 'cancelled', 'stopped', 'interrupted', 'budget-stopped'].includes(task.status) && finishedToday(task)).length,
        decisions: tasks.filter(task => task.status === 'needs-decision' || task.attention?.length).length,
        artifacts: overviewArtifacts(model).filter(item => sameLocalDay(item.at, now)).length,
      }
    }

    function artifactProjectLabel(item, projects) {
      const project = item.project
      if (project && typeof project === 'object') return project.name || project.cwd || '默认工作区'
      return projects.get(project) ?? project ?? '默认工作区'
    }

    function ArtifactLibrary({ model, onLoad, onArtifact }) {
      const [search, setSearch] = react.useState(model.artifactsQuery?.q ?? '')
      const [view, setView] = react.useState('grid')
      const query = model.artifactsQuery ?? { q: '', kind: '', project: '', from: '', to: '' }
      const projects = new Map((model.workbench?.projects ?? []).map(project => [project.cwd, project.name]))
      const kinds = new Set([
        query.kind, ...(model.artifacts ?? []).map(artifactKind), ...overviewArtifacts(model).map(artifactKind),
      ].filter(Boolean))
      const filtered = Boolean(query.q || query.kind || query.project || query.from || query.to)
      const load = (kind = query.kind, project = query.project, from = query.from, to = query.to) =>
        onLoad({ q: search.trim(), kind, project, from, to })
      const tools = h('div', { className: 'dsa-artifact-tools' },
        h('form', { className: 'dsa-answer-row', onSubmit: event => { event.preventDefault(); load() } },
          h('input', { type: 'search', className: 'dsa-answer-input', value: search, 'aria-label': '搜索产物',
            placeholder: '搜索产物', onChange: event => setSearch(event.target.value) }),
          h('button', { type: 'submit', className: 'dsa-linkbtn', disabled: model.artifactsLoading }, '搜索')),
        h('div', { className: 'dsa-artifact-filters' },
          h('select', { className: 'dsa-answer-input', value: query.kind, 'aria-label': '产物类型',
            onChange: event => load(event.target.value, query.project) },
          h('option', { value: '' }, '全部类型'), [...kinds].sort().map(kind => h('option', { key: kind, value: kind }, artifactKindLabel(kind)))),
          h('select', { className: 'dsa-answer-input', value: query.project, 'aria-label': '产物工作区',
            onChange: event => load(query.kind, event.target.value) },
          h('option', { value: '' }, '全部工作区'), [...projects].map(([cwd, name]) => h('option', { key: cwd, value: cwd }, name)))),
        h('div', { className: 'dsa-artifact-filters' },
          h('label', { className: 'dsa-more-field' }, '开始日期', h('input', { type: 'date', className: 'dsa-answer-input',
            value: query.from ?? '', 'aria-label': '产物开始日期', onChange: event => load(query.kind, query.project, event.target.value, query.to) })),
          h('label', { className: 'dsa-more-field' }, '结束日期', h('input', { type: 'date', className: 'dsa-answer-input',
            value: query.to ?? '', 'aria-label': '产物结束日期', onChange: event => load(query.kind, query.project, query.from, event.target.value) }))),
        h('div', { className: 'dsa-artifact-filters', role: 'group', 'aria-label': '产物视图' },
          h('button', { type: 'button', className: 'dsa-chip', 'aria-pressed': view === 'grid', onClick: () => setView('grid') }, '网格'),
          h('button', { type: 'button', className: 'dsa-chip', 'aria-pressed': view === 'list', onClick: () => setView('list') }, '列表')))
      const cards = (model.artifacts ?? []).map(item => h('button', { key: item.id, type: 'button',
        className: 'dsa-artifact-card', disabled: model.artifactsLoading, onClick: () => onArtifact(item) },
        h('span', { className: 'dsa-artifact-title' },
          h('span', { className: 'dsa-file-icon' }, FileTypeIcon ? h(FileTypeIcon, { path: item.href ?? item.path, size: 16 }) : h(Icon, { of: 'code', size: 14 })),
          h('span', null, artifactDisplayName(item, item))),
        h('span', { className: 'dsa-artifact-goal' }, item.goal ? userFacingText(item.goal, 100) : '产物'),
        h('span', { className: 'dsa-artifact-meta' },
          h('span', null, artifactProjectLabel(item, projects)),
          h('span', null, artifactKindLabel(artifactKind(item))), item.runStatus ? h('span', null, friendlyStatus(item.runStatus)) : null,
          formatBytes(item.bytes) ? h('span', null, formatBytes(item.bytes)) : null,
          item.versionCount > 1 ? h('span', null, `${item.versionCount} 个版本`) : null,
          formatTime(item.at ?? item.createdAt ?? item.finishedAt) ? h('span', null, formatTime(item.at ?? item.createdAt ?? item.finishedAt)) : null)))
      return h('div', { className: 'dsa-workbench-scroll', 'aria-label': '全局产物' },
        tools,
        model.artifactsError ? h('div', { className: 'dsa-artifact-error', role: 'alert' },
          `产物读取失败：${model.artifactsError}`,
          h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => load() }, '重试')) : null,
        model.artifactsLoading ? h('div', { className: 'dsa-workbench-empty', role: 'status' }, '正在读取产物…') : null,
        !model.artifactsLoading && !model.artifactsError && cards.length === 0
          ? h('div', { className: 'dsa-workbench-empty' }, filtered ? '没有找到匹配的产物' : '暂无产物') : null,
        h('div', { className: `dsa-artifact-grid dsa-artifact-${view}` }, cards))
    }

    function automationRecords(data) {
      return (data?.sessions ?? []).flatMap(session => (session.rows ?? [])
        .filter(run => run.origin?.kind === 'scheduled')
        .map(run => ({
          ...run, sessionId: run.parentSessionId ?? session.sessionId,
          sessionTitle: session.title, cwd: session.cwd,
        }))).sort((left, right) => timeValue(right.finishedAt, right.startedAt, right.createdAt)
        - timeValue(left.finishedAt, left.startedAt, left.createdAt))
    }

    function Automation({ model, onLoad, onOpen }) {
      const records = automationRecords(model.automation)
      return h('div', { className: 'dsa-workbench-scroll', 'aria-label': '自动化记录' },
        h('div', { className: 'dsa-overview-section' },
          h('h3', null, '最近执行记录'),
          model.automationError ? h('div', { className: 'dsa-automation-error', role: 'alert' },
            `自动化记录读取失败：${model.automationError}`,
            h('button', { type: 'button', className: 'dsa-linkbtn', onClick: onLoad }, '重试')) : null,
          model.automationLoading ? h('div', { className: 'dsa-workbench-empty', role: 'status' }, '正在读取自动化记录…') : null,
          !model.automationLoading && records.length === 0 ? h('div', { className: 'dsa-workbench-empty' },
            '暂无自动化执行记录', model.automation?.reason ? h('div', null, model.automation.reason) : null) : null,
          h('div', { className: 'dsa-automation-list' }, records.slice(0, 30).map(run => {
            const content = [
              h('strong', { key: 'goal' }, run.goal || run.title || '自动化执行'),
              h('span', { key: 'session', className: 'dsa-overview-meta' }, run.sessionTitle || run.sessionId || '自动化任务'),
              h('span', { key: 'meta', className: 'dsa-artifact-meta' },
                h('span', null, STATUS_LABELS[run.status] ?? run.status ?? ''),
                run.cwd ? h('span', null, run.cwd) : null,
                formatTime(run.finishedAt ?? run.startedAt ?? run.createdAt) ? h('span', null, formatTime(run.finishedAt ?? run.startedAt ?? run.createdAt)) : null),
            ]
            return run.id ? h('button', { key: `${run.sessionId}:${run.id}`, type: 'button', className: 'dsa-automation-record',
              onClick: () => onOpen(run.id, run.sessionId) }, content)
              : h('div', { key: `${run.sessionId}:${run.goal}`, className: 'dsa-automation-record' }, content)
          }))))
    }

    function ActionButton({ model, dispatch, confirmKey, label, confirmLabel, detail, onConfirm, disabled = false, busy = false, ariaLabel }) {
      const confirming = model?.more?.confirming?.[confirmKey] === true
      const focusLater = callback => {
        if (typeof requestAnimationFrame === 'function' && typeof document !== 'undefined') requestAnimationFrame(callback)
      }
      const ask = () => {
        dispatch?.({ type: 'setMoreConfirm', key: confirmKey, confirming: true })
        focusLater(() => [...document.querySelectorAll('[data-confirm-action="confirm"]')]
          .find(node => node.closest('[data-confirm-key]')?.dataset.confirmKey === confirmKey)?.focus?.())
      }
      const cancel = () => {
        dispatch?.({ type: 'setMoreConfirm', key: confirmKey, confirming: false })
        focusLater(() => [...document.querySelectorAll('[data-action-key]')]
          .find(node => node.dataset.actionKey === confirmKey)?.focus?.())
      }
      if (busy) return h('button', { type: 'button', className: 'dsa-linkbtn', disabled: true, 'aria-busy': 'true', 'aria-label': ariaLabel }, '处理中…')
      if (!confirming) return h('button', {
        'data-action-key': confirmKey, type: 'button', className: 'dsa-linkbtn', disabled, onClick: ask, 'aria-label': ariaLabel,
      }, label)
      return h('span', { className: 'dsa-more-confirm', 'data-confirm-key': confirmKey, role: 'alert' },
        h('span', null, detail ?? `确认${label}？`),
        h('button', {
          'data-confirm-action': 'confirm', type: 'button', className: 'dsa-linkbtn', disabled,
          onClick: async () => { if (await onConfirm?.() !== false) cancel() },
        }, confirmLabel),
        h('button', { type: 'button', className: 'dsa-linkbtn', onClick: cancel }, '取消'))
    }

    function MoreHub({ model, dispatch, artifacts, inbox }) {
      const more = model.more ?? initialMore()
      const entry = MORE_ENTRIES.find(item => item.id === more.panel)
      const panelRef = react.useRef(null)
      const cardRefs = react.useRef(new Map())
      const hadPanel = react.useRef(false)
      const settingsToggleRef = react.useRef(null)
      const settingsBackRef = react.useRef(null)
      const hadSettings = react.useRef(false)
      const [showSettings, setShowSettings] = react.useState(false)
      react.useEffect(() => {
        if (more.panel) panelRef.current?.focus?.()
        else if (hadPanel.current) (cardRefs.current.get(more.lastPanel) ?? document.getElementById('dsa-tab-more'))?.focus?.()
        hadPanel.current = Boolean(more.panel)
      }, [more.panel])
      react.useEffect(() => {
        if (!hadSettings.current) {
          hadSettings.current = true
          return
        }
        const target = showSettings ? settingsBackRef.current : settingsToggleRef.current
        target?.focus?.()
      }, [showSettings])
      const open = panel => dispatch({ type: 'openMore', panel })
      const cardKeys = event => {
        if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
        const cards = [...cardRefs.current.values()].filter(Boolean)
        const index = cards.indexOf(event.target)
        if (index < 0) return
        event.preventDefault()
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? cards.length - 1
          : ['ArrowRight', 'ArrowDown'].includes(event.key) ? (index + 1) % cards.length : (index - 1 + cards.length) % cards.length
        cards[next]?.focus?.()
      }
      const groupCards = group => h('section', { key: group, className: 'dsa-more-group' },
        group === '常用' ? null : h('h3', { className: 'dsa-more-group-title' }, group),
        h('div', { className: 'dsa-more-grid' }, MORE_ENTRIES.filter(item => item.group === group).map(item =>
          h('button', {
            key: item.id, type: 'button', className: 'dsa-more-card', ref: node => {
              if (node) cardRefs.current.set(item.id, node)
              else cardRefs.current.delete(item.id)
            },
            onClick: () => open(item.id), 'aria-label': item.label, title: item.description,
          },
          h('span', { className: 'dsa-more-card-icon', 'aria-hidden': true }, h(Icon, { of: item.icon, size: 17 })),
          h('span', { className: 'dsa-more-card-copy' }, h('strong', null, item.label))))))
      const content = more.panel === 'artifacts' ? artifacts
        : more.panel === 'inbox' ? inbox
          : more.panel === 'notifications' ? h(NotificationsPanel, { model, dispatch })
              : more.panel === 'capabilities' ? h(CapabilitiesPanel, { model, dispatch })
                : more.panel === 'memory' ? h(MemoryPanel, { model, dispatch })
                  : more.panel === 'repo-wiki' ? h(RepoWikiPanel, { model, dispatch })
                  : more.panel === 'runtime' ? h(RuntimePanel, { model, dispatch })
                    : more.panel === 'evidence' ? h(EvidencePanel, { model, dispatch })
                      : more.panel === 'cost' ? h(CostPanel, { model, dispatch })
                        : more.panel === 'profiles' ? h(ProfilesPanel, { model, dispatch })
                          : more.panel === 'device' ? h(DevicePanel, { model, dispatch })
                            : more.panel === 'plan' ? h(PlanPreviewPanel, { model, dispatch })
                              : more.panel === 'shares' ? h(SharesPanel, { model, dispatch })
                                : more.panel === 'market' ? h(MarketPanel, { model, dispatch })
                                  : more.panel === 'cloud-worker' ? h(CloudWorkerPanel, { model, dispatch })
                                    : h(CollectionPanel, { model, dispatch, panel: more.panel })
      return h('div', { className: 'dsa-workbench-scroll', 'aria-label': '更多' },
        more.panel ? h('section', {
          className: 'dsa-more-panel', ref: panelRef, tabIndex: -1, role: 'region', 'aria-labelledby': 'dsa-more-title',
          onKeyDown: event => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            event.stopPropagation()
            dispatch({ type: 'closeMore' })
          },
        },
        h('div', { className: 'dsa-more-head' },
          h(IconButton, { icon: 'back', label: '返回更多', onClick: () => dispatch({ type: 'closeMore' }) }),
          h('h2', { id: 'dsa-more-title' }, entry?.label ?? '更多')),
        more.error ? h('div', { className: 'dsa-more-error', role: 'alert' },
          more.error,
          h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => dispatch({ type: 'loadMore', panel: more.panel, force: true }) }, '重试')) : null,
        more.loading ? h('div', { className: 'dsa-workbench-empty', role: 'status' }, '正在读取…') : null,
        !more.loading ? h('div', { className: 'dsa-more-content' }, content) : null)
          : h('div', { className: 'dsa-more-groups', onKeyDown: cardKeys },
            showSettings ? h('div', { className: 'dsa-more-settings-view' },
              h('button', { type: 'button', ref: settingsBackRef, className: 'dsa-linkbtn dsa-more-back', onClick: () => setShowSettings(false) }, '返回常用'),
              groupCards('高级设置'))
              : h('div', null,
                groupCards('常用'),
                h('button', { type: 'button', ref: settingsToggleRef, className: 'dsa-more-settings-toggle', 'aria-label': '高级设置', onClick: () => setShowSettings(true) },
                  h(Icon, { of: 'panel', size: 16 }), h('span', null, '高级设置'), h(Icon, { of: 'right', size: 14 })))))
    }

    function NotificationsPanel({ model, dispatch }) {
      const data = model.more.notifications ?? {}
      const preferences = data.preferences ?? {
        events: { added: 'inbox', completed: 'both', failed: 'both', decision: 'both', approval: 'both', artifact: 'inbox' },
        channels: ['inbox', 'push'], maxPushPerHour: 3,
        dailyBrief: { enabled: true, time: '09:00', timeZone: 'UTC', channels: ['inbox'] },
        quietHours: { enabled: false, start: '22:00', end: '08:00', timeZone: 'UTC', except: [] },
      }
      const eventLabels = { added: '新增', completed: '完成', failed: '失败', decision: '需要决定', approval: '审批', artifact: '产物就绪', dailyBrief: '每日简报' }
      const [draft, setDraft] = react.useState(preferences)
      const busy = model.more.busy?.notifications === true
      react.useEffect(() => setDraft(preferences), [data.revision, preferences.dailyBrief?.time, preferences.quietHours?.start])
      const patch = (group, key, value) => setDraft(current => ({
        ...current, [group]: { ...current[group], [key]: value },
      }))
      const toggleChannel = (group, channel, checked) => {
        const current = draft[group]?.channels ?? []
        const channels = checked ? [...new Set([...current, channel])] : current.filter(value => value !== channel)
        if (channels.length) patch(group, 'channels', channels)
      }
      const brief = data.brief ?? data.dailyBrief
      return h('div', null,
        h('section', { className: 'dsa-more-section' },
          h('h3', null, '每日简报'),
          brief ? h('div', { className: 'dsa-more-list' },
            h('div', { className: 'dsa-more-meta' }, brief.date ?? '', brief.nextAt ? `下次：${formatTime(brief.nextAt)}` : ''),
            h('pre', { className: 'dsa-more-code' }, brief.text ?? '今日暂无通知活动'))
            : h('div', { className: 'dsa-workbench-empty' }, draft.dailyBrief?.enabled === false ? '每日简报已关闭' : '暂无简报内容')),
        h('form', { className: 'dsa-more-section dsa-more-form', onSubmit: event => {
          event.preventDefault()
          return dispatch({ type: 'saveNotifications', patch: { events: draft.events, channels: draft.channels,
            maxPushPerHour: draft.maxPushPerHour, dailyBrief: draft.dailyBrief, quietHours: draft.quietHours } })
        } },
        h('h3', null, '通知偏好'),
        Object.entries(eventLabels).map(([event, label]) => h('label', { key: event, className: 'dsa-more-field' }, label, h('select', {
          className: 'dsa-answer-input', value: draft.events?.[event] ?? 'inbox', disabled: busy,
          onChange: change => patch('events', event, change.target.value),
        }, h('option', { value: 'off' }, '关闭'), h('option', { value: 'inbox' }, '仅收件箱'),
          h('option', { value: 'push' }, '仅推送'), h('option', { value: 'both' }, '收件箱并推送')))),
        ['inbox', 'push'].map(channel => h('label', { key: `channel-${channel}`, className: 'dsa-more-check' }, h('input', {
          type: 'checkbox', checked: draft.channels?.includes(channel) === true, disabled: busy,
          onChange: event => toggleChannel('channels', channel, event.target.checked),
        }), `启用${CHANNEL_LABELS[channel] ?? channel}通道`)),
        h('label', { className: 'dsa-more-field' }, '每小时最多推送', h('input', {
          type: 'number', min: 0, max: 1000, className: 'dsa-answer-input', value: draft.maxPushPerHour ?? 3, disabled: busy,
          onChange: event => patch('maxPushPerHour', Number(event.target.value)),
        })),
        h('label', { className: 'dsa-more-check' }, h('input', {
          type: 'checkbox', checked: draft.dailyBrief?.enabled === true, disabled: busy,
          onChange: event => patch('dailyBrief', 'enabled', event.target.checked),
        }), '启用每日简报'),
        h('label', { className: 'dsa-more-field' }, '简报时间', h('input', {
          type: 'time', className: 'dsa-answer-input', value: draft.dailyBrief?.time ?? '09:00', disabled: busy,
          onChange: event => patch('dailyBrief', 'time', event.target.value),
        })),
        h('label', { className: 'dsa-more-field' }, '简报时区', h('input', {
          className: 'dsa-answer-input', value: draft.dailyBrief?.timeZone ?? 'UTC', disabled: busy,
          onChange: event => patch('dailyBrief', 'timeZone', event.target.value),
        })),
        ['inbox', 'push'].map(channel => h('label', { key: channel, className: 'dsa-more-check' }, h('input', {
          type: 'checkbox', checked: draft.dailyBrief?.channels?.includes(channel) === true, disabled: busy,
          onChange: event => toggleChannel('dailyBrief', channel, event.target.checked),
        }), `简报送达至${CHANNEL_LABELS[channel] ?? channel}`)),
        h('label', { className: 'dsa-more-check' }, h('input', {
          type: 'checkbox', checked: draft.quietHours?.enabled === true, disabled: busy,
          onChange: event => patch('quietHours', 'enabled', event.target.checked),
        }), '启用免打扰'),
        h('label', { className: 'dsa-more-field' }, '免打扰开始', h('input', {
          type: 'time', className: 'dsa-answer-input', value: draft.quietHours?.start ?? '22:00', disabled: busy,
          onChange: event => patch('quietHours', 'start', event.target.value),
        })),
        h('label', { className: 'dsa-more-field' }, '免打扰结束', h('input', {
          type: 'time', className: 'dsa-answer-input', value: draft.quietHours?.end ?? '08:00', disabled: busy,
          onChange: event => patch('quietHours', 'end', event.target.value),
        })),
        h('label', { className: 'dsa-more-field' }, '免打扰时区', h('input', {
          className: 'dsa-answer-input', value: draft.quietHours?.timeZone ?? 'UTC', disabled: busy,
          onChange: event => patch('quietHours', 'timeZone', event.target.value),
        })),
        h('div', { className: 'dsa-more-meta' }, '免打扰例外'),
        ['added', 'completed', 'failed', 'decision', 'approval', 'artifact', 'dailyBrief'].map(event => h('label', { key: event, className: 'dsa-more-check' }, h('input', {
          type: 'checkbox', checked: draft.quietHours?.except?.includes(event) === true, disabled: busy,
          onChange: change => {
            const current = draft.quietHours?.except ?? []
            patch('quietHours', 'except', change.target.checked ? [...new Set([...current, event])] : current.filter(value => value !== event))
          },
        }), `${eventLabels[event] ?? event}${event === 'dailyBrief' ? '发送' : '发生'}`)),
        h('button', { type: 'submit', className: 'dsa-chip', disabled: busy }, busy ? '正在保存…' : '保存通知偏好')))
    }

    function CapabilitiesPanel({ model, dispatch }) {
      const data = model.more.capabilities ?? {}
      const busy = model.more.busy ?? {}
      const draft = model.more.mcpDraft ?? { name: '', transport: 'stdio', command: 'node', args: '', url: '', env: '', timeoutMs: '' }
      const envLines = draft.env.split('\n').map(line => line.trim()).filter(Boolean)
      const envInvalid = envLines.some(line => {
        const separator = line.indexOf('=')
        return separator <= 0 || !/^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(line.slice(separator + 1).trim())
      })
      const loadedSkill = model.more.loadedSkill
      const field = (key, value) => dispatch({ type: 'updateMcpDraft', patch: { [key]: value } })
      const addServer = () => {
        if (envInvalid) throw new Error('环境变量只接受 ${ENV_VAR} 引用，不能填写明文凭据')
        const server = { transport: draft.transport, enabled: true }
        if (draft.transport === 'stdio') {
          server.command = draft.command.trim()
          server.args = draft.args.split('\n').map(value => value.trim()).filter(Boolean)
        } else server.url = draft.url.trim()
        const env = Object.fromEntries(draft.env.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
          const separator = line.indexOf('=')
          return separator > 0 ? [line.slice(0, separator).trim(), line.slice(separator + 1).trim()] : null
        }).filter(Boolean))
        if (Object.keys(env).length) server.env = env
        if (draft.timeoutMs) server.timeoutMs = Number(draft.timeoutMs)
        return dispatch({ type: 'capabilityAction', name: draft.name.trim(), action: 'add', server,
          expectedSettingsRevision: data.settingsRevision })
      }
      const action = (name, operation, enabled) => dispatch({
        type: 'capabilityAction', name, action: operation, enabled,
        expectedSettingsRevision: data.settingsRevision,
      })
      const group = (title, collection, key, empty) => h('section', { className: 'dsa-more-section' },
        h('h3', null, title),
        listOf(collection?.[key]).length ? h('div', { className: 'dsa-more-list' }, collection[key].map((item, index) => {
          const name = item.name ?? `${title} ${index + 1}`
          const rowBusy = busy[`capability:${name}:probe`] || busy[`capability:${name}:restart`] || busy[`capability:${name}:setEnabled`]
          return h('div', { key: name, className: 'dsa-more-row' },
            h('div', { className: 'dsa-more-row-head' }, h('span', { className: 'dsa-more-row-title' }, name), h('span', { className: 'dsa-status' }, friendlyLabel(item.status ?? (item.enabled === false ? 'disabled' : 'enabled'), {
              enabled: '已启用', disabled: '已停用', available: '可用', unavailable: '不可用', connected: '已连接', error: '异常', unknown: '未知',
            }))),
            item.description ? h('div', { className: 'dsa-detail-label' }, item.description) : null,
            [item.scope, item.version, item.provider, item.transport, item.owner, item.kind, item.type, item.resource, item.action, item.effect, item.scopes?.join('、')].some(Boolean)
              ? h('details', { className: 'dsa-more-technical' }, h('summary', null, '连接详情'),
                h('div', { className: 'dsa-more-meta' }, item.scope, item.version, item.provider, item.transport, item.owner,
                  item.kind, item.type, item.resource, item.action, item.effect, item.scopes?.join('、'))) : null,
            title === 'MCP 连接器' ? h('div', { className: 'dsa-more-actions' },
              h('button', { type: 'button', className: 'dsa-linkbtn', disabled: rowBusy || item.enabled === false, onClick: () => action(name, 'probe') }, '探测'),
              h('button', { type: 'button', className: 'dsa-linkbtn', disabled: rowBusy || item.enabled === false, onClick: () => action(name, 'restart') }, '重启'),
              h('button', {
                type: 'button', className: 'dsa-linkbtn', disabled: rowBusy || item.manageable === false || item.pluginOwned === true,
                onClick: () => action(name, 'setEnabled', item.enabled === false),
              }, item.enabled === false ? '启用' : '停用')) : null,
            title === 'Skills' && item.imported ? h('div', { className: 'dsa-more-actions' },
              h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy[`capability:${name}:loadSkill`],
                onClick: () => action(name, 'loadSkill') }, '按需加载'),
              h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy[`capability:${name}:setSkillEnabled`],
                onClick: () => action(name, 'setSkillEnabled', item.enabled === false) }, item.enabled === false ? '启用 Skill' : '停用 Skill')) : null)
        })) : h('div', { className: 'dsa-workbench-empty' }, empty))
      return h('div', null,
        h('div', { className: 'dsa-more-meta' }, `设置版本：${data.settingsRevision ?? '—'}`),
        data.available === false ? h('div', { className: 'dsa-more-error' }, '当前宿主未提供能力中心') : null,
        h('section', { className: 'dsa-more-section dsa-more-editor', 'aria-label': '添加 MCP 连接器' },
          h('h3', null, '添加 MCP 连接器'),
          h('label', { className: 'dsa-more-field' }, '名称', h('input', { className: 'dsa-answer-input', value: draft.name,
            'aria-label': 'MCP 名称', onChange: event => field('name', event.target.value) })),
          h('label', { className: 'dsa-more-field' }, '传输', h('select', { className: 'dsa-answer-input', value: draft.transport,
            'aria-label': 'MCP 传输', onChange: event => field('transport', event.target.value) },
          h('option', { value: 'stdio' }, 'stdio'), h('option', { value: 'http' }, 'HTTP'), h('option', { value: 'sse' }, 'SSE'))),
          draft.transport === 'stdio' ? h(ReactFragment, null,
            h('label', { className: 'dsa-more-field' }, '命令', h('input', { className: 'dsa-answer-input', value: draft.command,
              'aria-label': 'MCP 命令', onChange: event => field('command', event.target.value) })),
            h('label', { className: 'dsa-more-field' }, '参数（每行一个）', h('textarea', { className: 'dsa-answer-input', value: draft.args,
              'aria-label': 'MCP 参数', onChange: event => field('args', event.target.value) })))
            : h('label', { className: 'dsa-more-field' }, 'HTTPS 地址', h('input', { className: 'dsa-answer-input', value: draft.url,
              'aria-label': 'MCP 地址', onChange: event => field('url', event.target.value) })),
          h('label', { className: 'dsa-more-field' }, '环境变量引用', h('textarea', { className: 'dsa-answer-input', value: draft.env,
            placeholder: 'TOKEN=${MCP_TOKEN}', 'aria-label': 'MCP 环境变量引用', onChange: event => field('env', event.target.value) })),
          h('label', { className: 'dsa-more-field' }, '超时（毫秒）', h('input', { className: 'dsa-answer-input', type: 'number', min: 100,
            value: draft.timeoutMs, 'aria-label': 'MCP 超时毫秒', onChange: event => field('timeoutMs', event.target.value) })),
          h('div', { className: envInvalid ? 'dsa-more-error' : 'dsa-more-meta' }, envInvalid
            ? '环境变量只能使用 ${ENV_VAR} 引用，请移除明文凭据。'
            : '只接受 ${ENV_VAR} 引用，不保存明文凭据；添加后由宿主加载，必要时手动重启。'),
          h(ActionButton, { model, dispatch, confirmKey: 'capability:add', label: '添加 MCP', confirmLabel: '确认添加',
            busy: busy['capability:add'] === true, disabled: data.mcp?.operations?.add !== true || envInvalid || !draft.name.trim()
              || (draft.transport === 'stdio' ? !draft.command.trim() : !draft.url.trim()),
            detail: '确认将这条 MCP 配置写入宿主 settings？', onConfirm: addServer })),
        group('Skills', data.skills, 'items', '暂无 Skill'),
        group('MCP 连接器', data.mcp, 'servers', '暂无 MCP 连接器'),
        group('授权与 Grants', data.grants, 'items', '暂无授权记录'),
        loadedSkill ? h('section', { className: 'dsa-more-section' },
          h('h3', null, `已加载 Skill · ${loadedSkill.name}`),
          h('div', { className: 'dsa-more-meta' }, loadedSkill.provider, loadedSkill.source, loadedSkill.path),
          h('pre', { className: 'dsa-more-code' }, loadedSkill.content)) : null,
        model.more.capabilityResult ? h('section', { className: 'dsa-more-section' },
          h('h3', null, '最近操作'), h('pre', { className: 'dsa-more-code' }, JSON.stringify(model.more.capabilityResult, null, 2))) : null)
    }

    function MemoryRow({ entry, model, dispatch }) {
      const [editing, setEditing] = react.useState(false)
      const [body, setBody] = react.useState(entry.body ?? '')
      const [confirming, setConfirming] = react.useState(false)
      const busy = model.more.busy?.[`memory:${entry.id}`] === true
      if (editing) return h('form', {
        className: 'dsa-more-row dsa-more-form', onSubmit: async event => {
          event.preventDefault()
          if (busy || body === entry.body) return
          const saved = await dispatch({ type: 'updateMemory', id: entry.id, expectedRevision: entry.revision, patch: { body } })
          if (saved) setEditing(false)
          return saved
        },
      },
      h('div', { className: 'dsa-more-row-head' }, h('span', { className: 'dsa-more-row-title' }, entry.title || '未命名记忆'), h('span', { className: 'dsa-more-meta' }, `修订 ${entry.revision ?? 1}`)),
      h('textarea', { className: 'dsa-answer-input dsa-more-code', rows: 5, value: body, 'aria-label': `编辑记忆 ${entry.title || '未命名记忆'}`, onChange: event => setBody(event.target.value) }),
      h('div', { className: 'dsa-more-actions' },
        h('button', { type: 'submit', className: 'dsa-linkbtn', disabled: busy || body === entry.body }, '保存记忆'),
        h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy, onClick: () => { setBody(entry.body ?? ''); setEditing(false) } }, '取消')))
      return h('div', { className: 'dsa-more-row' },
        h('div', { className: 'dsa-more-row-head' }, h('span', { className: 'dsa-more-row-title' }, entry.title || '未命名记忆'), h('span', { className: 'dsa-status' }, friendlyLabel(entry.status ?? entry.type, {
          active: '有效', archived: '已归档', pinned: '已固定', user: '用户记忆', auto: '自动记忆', preference: '偏好', fact: '事实',
        }))),
        h('div', { className: 'dsa-detail-label' }, entry.body || '（空记录）'),
        h('details', { className: 'dsa-more-technical' }, h('summary', null, '记录信息'),
          h('div', { className: 'dsa-more-meta' }, entry.type, entry.scope, entry.project, entry.task, entry.phase, `修订 ${entry.revision ?? 1}`)),
        entry.editable || entry.forgettable ? h('div', { className: 'dsa-more-actions' },
          entry.editable ? h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy, onClick: () => setEditing(true) }, '编辑') : null,
          entry.forgettable ? h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy, onClick: () => setConfirming(true) }, '遗忘') : null,
          confirming ? h('span', { className: 'dsa-meta' }, '遗忘后不可恢复') : null,
          confirming ? h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy, onClick: async () => {
            if (await dispatch({ type: 'forgetMemory', id: entry.id, expectedRevision: entry.revision })) setConfirming(false)
          } }, '确认遗忘') : null,
          confirming ? h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy, onClick: () => setConfirming(false) }, '取消') : null)
          : h('span', { className: 'dsa-more-meta' }, '只读记录'))
    }

    function MemoryPanel({ model, dispatch }) {
      const data = model.more.memory ?? {}
      const [search, setSearch] = react.useState(model.more.memoryQuery ?? '')
      const entries = listOf(data.entries)
      return h('div', null,
        h('form', { className: 'dsa-more-section dsa-more-form', onSubmit: event => {
          event.preventDefault()
          return dispatch({ type: 'searchMemory', query: search.trim() })
        } },
        h('h3', null, '搜索记忆'),
        h('div', { className: 'dsa-more-actions' },
          h('input', { type: 'search', className: 'dsa-answer-input', value: search, 'aria-label': '搜索记忆', placeholder: '标题、正文、标签或任务', onChange: event => setSearch(event.target.value) }),
          h('button', { type: 'submit', className: 'dsa-linkbtn', disabled: model.more.busy?.memory === true }, '搜索'))),
        data.enabled === false ? h('div', { className: 'dsa-more-error' }, '记忆服务未启用') : null,
        entries.length ? h('div', { className: 'dsa-more-list' }, entries.map(entry =>
          h(MemoryRow, { key: entry.id, entry, model, dispatch }))) : h('div', { className: 'dsa-workbench-empty' }, '暂无匹配的记忆'))
    }

    function RepoWikiPanel({ model, dispatch }) {
      const data = model.more.repoWiki ?? {}
      const card = model.more.repoWikiCard
      const projectPath = String(model.more.repoWikiPath || model.project?.cwd || '')
      const [pathDraft, setPathDraft] = react.useState(projectPath)
      const [queryDraft, setQueryDraft] = react.useState(model.more.repoWikiQuery ?? '')
      const [pagePath, setPagePath] = react.useState('/overview')
      const pages = listOf(data.wiki)
      const page = pages.find(item => item.path === pagePath) ?? pages[0]
      const modules = listOf(data.modules)
      const [relation, setRelation] = react.useState({ sourcePath: '/', targetPath: '', kind: 'depends_on', reason: '' })
      const busy = model.more.busy?.['repo-wiki'] === true
      const labels = {
        overview: '概览', architecture_design: '架构设计', tech_stack: '技术栈', coding_conventions: '编码约定',
        unique_setup_and_commands: '搭建与命令', configuration_system: '配置系统', dependency_management: '依赖管理',
        logging_system: '日志系统', error_handling: '错误处理', build_system: '构建系统', frontend_style: '前端风格',
      }
      react.useEffect(() => setPathDraft(projectPath), [projectPath])
      const sourceUrl = source => {
        const root = encodeURI(projectPath.replaceAll('\\', '/').replace(/\/$/, ''))
        const relative = String(source?.path ?? '').replaceAll('\\', '/').split('/').map(encodeURIComponent).join('/')
        return `file:///${root}/${relative}#L${source?.lineStart ?? 1}`
      }
      const sourceLinks = sources => listOf(sources).length ? h('div', { className: 'dsa-more-meta' },
        listOf(sources).slice(0, 6).map((source, index) => {
          const path = String(source?.path ?? '').replaceAll('\\', '/')
          const name = path.split('/').pop() || '来源文件'
          return h('a', { key: index, className: 'dsa-md-link', href: sourceUrl(source), target: '_blank', rel: 'noreferrer noopener', title: path },
            `${name}${source.lineEnd ? `:${source.lineStart}-${source.lineEnd}` : source.lineStart ? `:${source.lineStart}` : ''}`)
        })) : null
      const cardButtons = (modulePath, cards) => h('div', { className: 'dsa-more-actions' },
        Object.keys(labels).filter(type => cards?.[type]).slice(0, 4).map(type => h('button', {
          key: type, type: 'button', className: 'dsa-chip', disabled: busy,
          onClick: () => dispatch({ type: 'readRepoWiki', path: `${modulePath === '/' ? '' : modulePath}/${type}` }),
        }, labels[type])))
      return h('div', null,
        h('section', { className: 'dsa-more-section dsa-more-form' },
          h('h3', null, '仓库路径'),
          h('input', { className: 'dsa-answer-input', value: pathDraft, 'aria-label': '仓库绝对路径', disabled: busy,
            placeholder: '例如 D:\\Codex\\project', onChange: event => {
              setPathDraft(event.target.value)
              dispatch({ type: 'updateRepoWikiPath', path: event.target.value })
            } }),
          h('div', { className: 'dsa-more-actions' },
            h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy || !pathDraft.trim(),
              onClick: () => dispatch({ type: 'generateRepoWiki', force: false }) }, data.projectPath ? '增量更新' : '生成知识'),
            h('button', { type: 'button', className: 'dsa-chip', disabled: busy || !pathDraft.trim(),
              onClick: () => dispatch({ type: 'generateRepoWiki', force: true }) }, '重新扫描'))),
        h('form', { className: 'dsa-more-section dsa-more-form', onSubmit: event => {
          event.preventDefault()
          return dispatch({ type: 'searchRepoWiki', query: queryDraft })
        } },
        h('h3', null, '搜索仓库知识'),
        h('div', { className: 'dsa-more-actions' },
          h('input', { type: 'search', className: 'dsa-answer-input', value: queryDraft, 'aria-label': '搜索仓库知识',
            placeholder: '模块、架构、约定或命令', onChange: event => setQueryDraft(event.target.value) }),
          h('button', { type: 'submit', className: 'dsa-linkbtn', disabled: busy || !data.projectPath }, '搜索'))),
        card ? h('section', { className: 'dsa-more-section' },
          h('h3', null, card.title),
          h('div', { className: 'dsa-more-meta' }, card.path, card.cardType),
          h(MarkdownContent, { text: card.body ?? '' }),
          sourceLinks(card.sources)) : null,
        page ? h('section', { className: 'dsa-more-section' },
          h('h3', null, '仓库文档'),
          h('div', { className: 'dsa-more-actions' }, pages.map(item => h('button', {
            key: item.path, type: 'button', className: 'dsa-chip', 'aria-pressed': page.path === item.path,
            onClick: () => setPagePath(item.path),
          }, item.title))),
          h(MarkdownContent, { text: page.body ?? '' }),
          sourceLinks(page.sources)) : null,
        modules.length ? h('details', { className: 'dsa-run-technical' },
          h('summary', null, '编辑模块关系'),
          h('form', { className: 'dsa-more-form', onSubmit: event => {
            event.preventDefault()
            if (!relation.targetPath || relation.sourcePath === relation.targetPath) return
            return dispatch({ type: 'linkRepoWiki', relation })
          } },
          h('label', { className: 'dsa-more-field' }, '来源模块', h('select', {
            className: 'dsa-answer-input', value: relation.sourcePath,
            onChange: event => setRelation(current => ({ ...current, sourcePath: event.target.value })),
          }, h('option', { value: '/' }, '仓库根'), modules.map(module => h('option', { key: module.slug, value: module.slug }, module.title)))),
          h('label', { className: 'dsa-more-field' }, '目标模块', h('select', {
            className: 'dsa-answer-input', value: relation.targetPath,
            onChange: event => setRelation(current => ({ ...current, targetPath: event.target.value })),
          }, h('option', { value: '' }, '请选择'), modules.map(module => h('option', { key: module.slug, value: module.slug }, module.title)))),
          h('label', { className: 'dsa-more-field' }, '关系', h('select', {
            className: 'dsa-answer-input', value: relation.kind,
            onChange: event => setRelation(current => ({ ...current, kind: event.target.value })),
          }, h('option', { value: 'depends_on' }, '依赖'), h('option', { value: 'related_to' }, '关联'))),
          h('input', { className: 'dsa-answer-input', value: relation.reason, 'aria-label': '关系原因',
            placeholder: '可选：为什么建立这个关系', onChange: event => setRelation(current => ({ ...current, reason: event.target.value })) }),
          h('button', { type: 'submit', className: 'dsa-linkbtn', disabled: busy || !relation.targetPath || relation.sourcePath === relation.targetPath }, '保存关系'))) : null,
        data.stats ? h('div', { className: 'dsa-more-statgrid' },
          h('div', { className: 'dsa-more-stat' }, h('strong', null, data.stats.modules ?? 0), h('span', null, '模块')),
          h('div', { className: 'dsa-more-stat' }, h('strong', null, data.stats.files ?? 0), h('span', null, '证据文件')),
          h('div', { className: 'dsa-more-stat' }, h('strong', null, Object.keys(data.stats.languages ?? {}).length), h('span', null, '语言')),
          h('div', { className: 'dsa-more-stat' }, h('strong', null, data.baseline?.head ? 'Git' : '目录'), h('span', null, '基线'))) : null,
        listOf(data.matches).length ? h('section', { className: 'dsa-more-section' },
          h('h3', null, '搜索结果'),
          h('div', { className: 'dsa-more-list' }, data.matches.map((match, index) => h('article', { key: index, className: 'dsa-more-row' },
            h('div', { className: 'dsa-more-row-head' }, h('span', { className: 'dsa-more-row-title' }, match.title), h('span', { className: 'dsa-status' }, labels[match.cardType] ?? match.cardType)),
            h('div', { className: 'dsa-more-meta' }, match.modulePath, match.snippet ? shortText(match.snippet) : ''),
            sourceLinks(match.sources))))) : null,
        data.repository ? h('section', { className: 'dsa-more-section' },
          h('h3', null, '仓库级知识'),
          h('div', { className: 'dsa-more-meta' }, data.repository.summary),
          cardButtons('/', data.repository.cards),
          sourceLinks(data.repository.sources)) : null,
        listOf(data.modules).length ? h('section', { className: 'dsa-more-section' },
          h('h3', null, '模块 ontology'),
          h('div', { className: 'dsa-more-list' }, data.modules.slice(0, 20).map(module => h('article', { key: module.slug, className: 'dsa-more-row' },
            h('div', { className: 'dsa-more-row-head' }, h('span', { className: 'dsa-more-row-title' }, module.title), h('span', { className: 'dsa-status' }, labels[module.cardType] ?? '模块')),
            h('div', { className: 'dsa-more-meta' }, module.summary, `依赖 ${listOf(module.depends_on).length} · 关联 ${listOf(module.related_to).length}`),
            cardButtons(module.slug, module.cards))))) : data.projectPath ? h('div', { className: 'dsa-workbench-empty' }, '没有识别到源码模块') : null,
        !data.projectPath ? h('div', { className: 'dsa-workbench-empty' }, '填写仓库路径后生成本地 ontology；不会修改源码或调用付费模型。') : null,
        data.stats?.truncated ? h('div', { className: 'dsa-more-error' }, '仓库超过扫描上限，知识图已截断；可提高 repoWiki.maxFiles/maxBytes 后重新扫描。') : null)
    }

    function RuntimePanel({ model, dispatch }) {
      const data = model.more.runtime ?? {}
      const draft = model.more.runtimeDraft ?? { source: 'auto', confirmStop: false, live: true, frameView: null, streamError: '', cursor: 0 }
      const update = patch => dispatch({ type: 'updateRuntimePanel', patch })
      const busy = model.more.busy?.runtime === true
      const control = data.control ?? {}
      const automatic = typeof control.automaticActions === 'boolean'
        ? BOOL_LABELS[String(control.automaticActions)] : friendlyLabel(control.automaticActions, MODE_LABELS)
      const runtimeAvailable = data.available === true
      react.useEffect(() => {
        if (!draft.live || data.available !== true || typeof EventSource === 'undefined') return undefined
        const stream = new EventSource(`${API}/runtime-view/events?cursor=${draft.cursor}`)
        const receive = message => {
          try {
            const frame = JSON.parse(message.data)
            const event = frame.event
            if (Number.isSafeInteger(event?.cursor)) update({ cursor: Math.max(draft.cursor, event.cursor) })
            dispatch({ type: 'applyRuntimeEvent', event })
            const next = event?.type === 'screenshot' ? event : event?.snapshot?.frame ?? event?.frame
            if (next?.path) update({ frameView: { path: next.path, seq: next.seq ?? next.capturedAt ?? event?.cursor ?? Date.now() } })
          } catch {
            update({ streamError: '运行时事件流返回了无法解析的数据' })
          }
        }
        stream.addEventListener('console', receive)
        stream.onopen = () => update({ streamError: '' })
        stream.onerror = () => update({ streamError: '运行时事件流连接失败；正在按事件游标重连' })
        return () => stream.close()
      }, [draft.live, data.available])
      react.useEffect(() => {
        const result = model.more.runtimeActionResult
        if (result?.path) update({ frameView: { path: result.path, seq: result.seq ?? result.capturedAt ?? Date.now() } })
      }, [model.more.runtimeActionResult])
      return h('div', null,
        h('section', { className: 'dsa-more-section' },
          h('h3', null, '运行时状态'),
          h('div', { className: 'dsa-more-meta' }, `模式：${friendlyLabel(control.mode, MODE_LABELS)}`, `自动操作：${automatic}`, data.currentAction?.name ? `当前动作：${data.currentAction.name}` : '', data.capturedAt ? formatTime(data.capturedAt) : ''),
          Object.keys(data.services ?? {}).length ? h('div', { className: 'dsa-more-meta' }, ...Object.entries(data.services ?? {}).map(([name, value]) => `${name}：${typeof value === 'boolean' ? BOOL_LABELS[String(value)] : friendlyLabel(value?.available ?? value, BOOL_LABELS)}`)) : null),
        !runtimeAvailable ? h('div', { className: 'dsa-more-error', role: 'status' }, data.available === false ? '当前宿主未提供可控制的运行时' : '运行时状态尚未确认，操作暂不可用') : null,
        h('section', { className: 'dsa-more-section dsa-more-form' },
          h('h3', null, '运行时操作'),
          h('label', { className: 'dsa-more-field' }, '截图来源', h('select', {
            className: 'dsa-answer-input', value: draft.source, onChange: event => update({ source: event.target.value }),
          }, h('option', { value: 'auto' }, '自动选择'), h('option', { value: 'browser' }, '浏览器'), h('option', { value: 'desktop' }, '桌面'))),
          h('div', { className: 'dsa-more-actions' },
            h('button', { type: 'button', className: 'dsa-chip', disabled: busy || !runtimeAvailable, onClick: () => dispatch({ type: 'runtimeAction', action: 'capture', payload: { source: draft.source } }) }, '截图'),
            h('button', { type: 'button', className: 'dsa-chip', 'aria-pressed': draft.live, disabled: !runtimeAvailable, onClick: () => update({ live: !draft.live }) }, draft.live ? '暂停实时画面' : '恢复实时画面'),
            h('button', { type: 'button', className: 'dsa-chip', disabled: busy || !runtimeAvailable, onClick: () => dispatch({ type: 'runtimeAction', action: 'takeover', payload: {} }) }, '接管'),
            h('button', { type: 'button', className: 'dsa-chip', disabled: busy || !runtimeAvailable, onClick: () => dispatch({ type: 'runtimeAction', action: 'release', payload: {} }) }, '释放'),
            h('button', { type: 'button', className: 'dsa-linkbtn dsa-stop-task', disabled: busy || !runtimeAvailable, onClick: () => update({ confirmStop: true }) }, '停止')),
          draft.confirmStop ? h('div', { className: 'dsa-more-actions', role: 'alert' },
            h('span', null, '停止会写入紧急停止标记并取消当前运行。'),
            h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy, onClick: () => dispatch({ type: 'runtimeAction', action: 'stop', payload: { runId: model.detail?.id ?? null } }) }, '确认停止'),
            h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => update({ confirmStop: false }) }, '取消')) : null),
        model.more.runtimeActionResult ? h('section', { className: 'dsa-more-section' },
          h('h3', null, '最近操作结果'),
          model.more.runtimeActionResult.path ? h('div', { className: 'dsa-more-meta' }, '截图已生成', model.more.runtimeActionResult.capturedAt ? formatTime(model.more.runtimeActionResult.capturedAt) : '') : null,
          h('details', { className: 'dsa-more-technical' }, h('summary', null, '技术详情'),
            h('pre', { className: 'dsa-more-code' }, JSON.stringify(model.more.runtimeActionResult, null, 2)))) : null,
        draft.streamError ? h('div', { className: 'dsa-more-error', role: 'alert' }, draft.streamError) : null,
        draft.frameView?.path ? h('section', { className: 'dsa-more-section' },
          h('h3', null, '实时画面'),
          h('img', { className: 'dsa-runtime-frame', alt: '当前浏览器或桌面画面',
            src: `${API}/runtime-view/frame?path=${encodeURIComponent(draft.frameView.path)}&seq=${encodeURIComponent(draft.frameView.seq)}` })) : null,
        listOf(data.actions).length ? h('section', { className: 'dsa-more-section' },
          h('h3', null, '最近动作'), h('div', { className: 'dsa-more-list' }, data.actions.slice(-12).reverse().map(item =>
            h('div', { key: item.id, className: 'dsa-more-row' }, h('span', { className: 'dsa-more-row-title' }, item.name), h('span', { className: 'dsa-more-meta' }, friendlyLabel(item.source, { browser: '浏览器', desktop: '桌面', auto: '自动' }), item.durationMs != null ? `${(item.durationMs / 1000).toFixed(1)} 秒` : ''))))) : null)
    }

    function EvidencePanel({ model, dispatch }) {
      const data = model.more.evidence ?? {}
      const runs = new Map([...(model.workbench?.runs ?? []), ...(model.runs ?? [])].filter(run => run?.id).map(run => [run.id, run]))
      if (model.detail?.id) runs.set(model.detail.id, model.detail)
      const selected = model.more.evidenceRunId || [...runs.keys()][0] || ''
      return h('div', null,
        h('section', { className: 'dsa-more-section dsa-more-form' },
          h('h3', null, '证据任务'),
          runs.size ? h('select', {
            className: 'dsa-answer-input', value: selected, 'aria-label': '证据任务',
            onChange: event => dispatch({ type: 'loadMore', panel: 'evidence', runId: event.target.value, force: true }),
          }, [...runs].map(([id, run]) => h('option', { key: id, value: id }, cleanRunTitle(run))))
            : h('div', { className: 'dsa-workbench-empty' }, '当前或最近任务中没有可加载的运行记录')),
        data.summary ? h('div', { className: 'dsa-more-statgrid' },
          h('div', { className: 'dsa-more-stat' }, h('strong', null, data.summary.total ?? 0), h('span', null, '证据总数')),
          h('div', { className: 'dsa-more-stat' }, h('strong', null, data.summary.byStatus?.passed ?? 0), h('span', null, '通过')),
          h('div', { className: 'dsa-more-stat' }, h('strong', null, data.summary.byStatus?.failed ?? 0), h('span', null, '失败')),
          h('div', { className: 'dsa-more-stat' }, h('strong', null, data.summary.byStatus?.unverified ?? 0), h('span', null, '无法核验'))) : null,
        listOf(data.cards).length ? h('div', { className: 'dsa-more-list' }, data.cards.map(card =>
          h('article', { key: card.id, className: 'dsa-more-row' },
            h('div', { className: 'dsa-more-row-head' }, h('span', { className: 'dsa-more-row-title' }, card.title), h('span', { className: 'dsa-status' }, friendlyLabel(card.status, { passed: '通过', failed: '失败', unverified: '无法核验', pending: '待核验' }))),
            h('details', { className: 'dsa-more-technical' }, h('summary', null, '证据信息'),
              h('div', { className: 'dsa-more-meta' }, card.category, card.kind, card.confidence?.level ? `置信度：${friendlyLabel(card.confidence.level, { high: '高', medium: '中', low: '低' })}` : '')),
            card.basis?.summary ? h('div', { className: 'dsa-detail-label' }, card.basis.summary) : null,
            listOf(card.basis?.evidence).length ? h('ul', { className: 'dsa-detail-label' }, card.basis.evidence.map((item, index) => h('li', { key: index }, item))) : null))) : h('div', { className: 'dsa-workbench-empty' }, '暂无质量证据'),
        data.confidencePolicy?.explanation ? h('div', { className: 'dsa-hint' }, data.confidencePolicy.explanation) : null)
    }

    function CostPanel({ model, dispatch }) {
      const data = model.more.cost ?? {}
      const draft = model.more.routeDraft ?? { role: 'worker', complexity: 'medium', tokens: '4000' }
      const routeResult = model.more.routeResult
      const budgetDraft = model.more.costBudgetDraft ?? { currency: 'USD', amount: '1' }
      const budgetAmount = Number(budgetDraft.amount)
      const budgetValid = Number.isFinite(budgetAmount) && budgetAmount >= 0
      const busy = model.more.busy?.cost === true
      const field = (key, value) => dispatch({ type: 'updateRouteDraft', patch: { [key]: value } })
      const currencies = Object.entries(data.byCurrency ?? {})
      return h('div', null,
        h('section', { className: 'dsa-more-section' },
          h('h3', null, '成本汇总'),
          h('div', { className: 'dsa-more-meta' }, `${data.runs ?? 0} 个运行`, `${data.records ?? 0} 条用量`,
            data.complete === false || listOf(data.unpricedItems).length ? '存在未定价用量' : data.complete === true ? '全部已定价' : '定价状态未确认'),
          currencies.length ? h('div', { className: 'dsa-more-statgrid' }, currencies.map(([currency, amount]) =>
            h('div', { key: currency, className: 'dsa-more-stat' }, h('strong', null, formatMicros(amount, currency)), h('span', null, currency))))
            : h('div', { className: 'dsa-workbench-empty' }, '暂无成本记录')),
        listOf(data.unpricedItems).length ? h('section', { className: 'dsa-more-section' },
          h('h3', null, '未定价项'),
          h('div', { className: 'dsa-more-list' }, data.unpricedItems.map((item, index) =>
            h('div', { key: `${item.model}:${item.runId}:${index}`, className: 'dsa-more-row' },
              h('span', { className: 'dsa-more-row-title' }, item.model || '未知模型'),
              h('span', { className: 'dsa-detail-label' }, conciseReason(item.reason)))))) : null,
        Object.keys(data.byModel ?? {}).length ? h('section', { className: 'dsa-more-section' },
          h('h3', null, '按模型'),
          h('div', { className: 'dsa-more-list' }, Object.entries(data.byModel).map(([name, item]) =>
            h('div', { key: name, className: 'dsa-more-row' },
              h('span', { className: 'dsa-more-row-title' }, name),
              h('span', { className: 'dsa-more-meta' }, `${item.calls ?? 0} 次调用`, `${item.totalTokens ?? 0} tokens`, item.priced === false ? '未定价' : formatMicros(item.amountMicros, item.usageByCurrency && Object.keys(item.usageByCurrency).length === 1 ? Object.keys(item.usageByCurrency)[0] : '')))))) : null,
        h('section', { className: 'dsa-more-section dsa-more-form' },
          h('h3', null, '成本预算'),
          h('label', { className: 'dsa-more-field' }, '币种', h('input', { className: 'dsa-answer-input', value: budgetDraft.currency,
            'aria-label': '预算币种', onChange: event => dispatch({ type: 'updateCostBudget', patch: { currency: event.target.value.toUpperCase() } }) })),
          h('label', { className: 'dsa-more-field' }, '最多花费', h('input', { className: 'dsa-answer-input', type: 'number', min: 0, step: '0.01', value: budgetDraft.amount,
            'aria-label': '预算金额', onChange: event => dispatch({ type: 'updateCostBudget', patch: { amount: event.target.value } }) })),
          h('button', { type: 'button', className: 'dsa-chip', disabled: busy || !budgetValid,
            onClick: () => dispatch({ type: 'saveCostBudget', currency: budgetDraft.currency, micros: Math.round(budgetAmount * 1_000_000) }) }, '保存预算')),
        h('section', { className: 'dsa-more-section dsa-more-form' },
          h('h3', null, '模型路由建议'),
          h('label', { className: 'dsa-more-field' }, '角色', h('select', { className: 'dsa-answer-input', value: draft.role,
            'aria-label': '路由角色', onChange: event => field('role', event.target.value) },
          h('option', { value: 'planner' }, '规划'), h('option', { value: 'worker' }, '执行'), h('option', { value: 'reviewer' }, '复核'), h('option', { value: 'aggregator' }, '汇总'))),
          h('label', { className: 'dsa-more-field' }, '复杂度', h('select', { className: 'dsa-answer-input', value: draft.complexity,
            'aria-label': '路由复杂度', onChange: event => field('complexity', event.target.value) },
          h('option', { value: 'low' }, '低'), h('option', { value: 'medium' }, '中'), h('option', { value: 'high' }, '高'))),
          h('label', { className: 'dsa-more-field' }, '预计输入 Tokens', h('input', { className: 'dsa-answer-input', type: 'number', min: 0, value: draft.tokens,
            'aria-label': '路由预计 Tokens', onChange: event => field('tokens', event.target.value) })),
          h('button', { type: 'button', className: 'dsa-chip', onClick: () => dispatch({ type: 'suggestRoute',
            role: draft.role, complexity: draft.complexity, inputTokens: Number(draft.tokens) }) }, '获取路由建议'),
          routeResult ? h('div', { className: 'dsa-more-meta' }, friendlyStatus(routeResult.status), routeResult.provider, routeResult.model,
            routeResult.reason, routeResult.estimatedMicros != null ? formatMicros(routeResult.estimatedMicros, routeResult.currency) : '') : null))
    }

    function ProfilesPanel({ model, dispatch }) {
      const profiles = listOf(model.more.profiles, 'profiles', 'items')
      const assistant = globalAssistantOf(model.more.profiles)
      const draft = model.more.profileDraft ?? assistantDraftFromProfile(assistant)
      const busy = model.more.busy?.[`profile:${GLOBAL_ASSISTANT_ID}:save`] === true
      const field = (key, value) => dispatch({ type: 'updateAssistantDraft', patch: { [key]: value } })
      const otherProfiles = profiles.filter(profile => profile.id !== GLOBAL_ASSISTANT_ID)
      return h('form', { className: 'dsa-more-section dsa-more-form', 'aria-label': '超级智能体设置', onSubmit: event => {
        event.preventDefault()
        if (busy || !String(draft.name ?? '').trim()) return
        return dispatch({ type: 'saveAssistantProfile' })
      } },
        h('label', { className: 'dsa-more-field' }, '显示名称', h('input', { className: 'dsa-answer-input', value: draft.name,
          maxLength: 120, 'aria-label': '超级智能体名称', onChange: event => field('name', event.target.value) })),
        h('label', { className: 'dsa-more-field' }, '模型', h('input', { className: 'dsa-answer-input', value: draft.model,
          maxLength: 200, placeholder: '留空使用默认模型', 'aria-label': '超级智能体模型', onChange: event => field('model', event.target.value) })),
        h('div', { className: 'dsa-more-actions' },
          h('button', { type: 'submit', className: 'dsa-chip', disabled: busy || !String(draft.name ?? '').trim() },
            busy ? '正在保存…' : '保存设置'),
          h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy,
            onClick: () => dispatch({ type: 'resetAssistantDraft' }) }, '撤销修改')),
        h('details', { className: 'dsa-run-technical' },
          h('summary', null, '高级选项'),
          h('div', { className: 'dsa-more-form' },
            h('label', { className: 'dsa-more-field' }, '头像', h('input', { className: 'dsa-answer-input', value: draft.avatar,
              maxLength: 2048, placeholder: 'assistant 或图片地址', 'aria-label': '超级智能体头像', onChange: event => field('avatar', event.target.value) })),
            h('label', { className: 'dsa-more-field' }, '服务提供方', h('input', { className: 'dsa-answer-input', value: draft.provider,
              maxLength: 200, placeholder: '使用默认路由', 'aria-label': '超级智能体 Provider', onChange: event => field('provider', event.target.value) })),
            h('label', { className: 'dsa-more-field' }, '可用工具', h('input', { className: 'dsa-answer-input', value: draft.tools,
              'aria-label': '超级智能体工具', onChange: event => field('tools', event.target.value) })),
            h('label', { className: 'dsa-more-field' }, '可用权限', h('input', { className: 'dsa-answer-input', value: draft.permissions,
              'aria-label': '超级智能体权限', onChange: event => field('permissions', event.target.value) })))),
        h('section', { className: 'dsa-more-section', 'aria-label': '超级智能体开关' },
          h('h3', null, '启用状态'),
          h('div', { className: 'dsa-more-meta' }, assistant?.enabled === true ? '超级智能体已启用。'
            : assistant?.enabled === false ? '超级智能体已停用，可以随时重新启用。' : '启用状态尚未确认。'),
          h(ActionButton, { model, dispatch,
            confirmKey: `profile:${GLOBAL_ASSISTANT_ID}:toggle`, label: assistant?.enabled === false ? '启用超级智能体' : '停用超级智能体',
            confirmLabel: assistant?.enabled === false ? '确认启用' : '确认停用', busy: model.more.busy?.[`profile:${GLOBAL_ASSISTANT_ID}`] === true,
            disabled: typeof assistant?.enabled !== 'boolean', detail: assistant?.enabled === false ? '确认启用超级智能体？' : '停用后超级智能体将不再处理新任务，已有任务不受影响。',
            onConfirm: () => dispatch({ type: 'toggleProfile', id: GLOBAL_ASSISTANT_ID, enabled: assistant?.enabled === false }),
          })),
        h('details', { className: 'dsa-run-technical' },
          h('summary', null, `其他 Agent 档案（${otherProfiles.length}）`),
          otherProfiles.length ? h('div', { className: 'dsa-more-list' }, otherProfiles.map(profile =>
            h('div', { key: profile.id, className: 'dsa-more-row' },
              h('div', { className: 'dsa-more-row-head' }, h('span', { className: 'dsa-more-row-title' }, profile.name ?? profile.id), h('span', { className: 'dsa-status' }, profile.enabled === false ? '已停用' : '已启用')),
              h('div', { className: 'dsa-more-meta' }, profile.model, `记忆：${profile.memoryScope ?? '—'}`, `工作区：${profile.workspaceScope ?? '—'}`),
              h(ActionButton, { model, dispatch, confirmKey: `profile:${profile.id}:toggle`,
                label: profile.enabled === false ? '启用' : '停用', confirmLabel: profile.enabled === false ? '确认启用' : '确认停用',
                busy: model.more.busy?.[`profile:${profile.id}`] === true, detail: `确认${profile.enabled === false ? '启用' : '停用'}${profile.name ?? profile.id}？`,
                onConfirm: () => dispatch({ type: 'toggleProfile', id: profile.id, enabled: profile.enabled === false }),
              }))))
            : h('div', { className: 'dsa-workbench-empty' }, '暂无其他 Agent 档案')))
    }

    function DevicePanel({ model, dispatch }) {
      const [name, setName] = react.useState('')
      const [scopes, setScopes] = react.useState(['chat', 'tasks'])
      const [expires, setExpires] = react.useState('86400')
      const devices = listOf(model.more.devices, 'devices', 'items')
      const busy = model.more.busy?.device === true
      const pairing = model.more.pairing
      return h('div', null,
        h('section', { className: 'dsa-more-section' },
          h('h3', null, '设备状态'),
          devices.length ? h('div', { className: 'dsa-more-list' }, devices.map(device =>
            h('div', { key: device.id, className: 'dsa-more-row' },
              h('div', { className: 'dsa-more-row-head' }, h('span', { className: 'dsa-more-row-title' }, device.name || '未命名设备'), h('span', { className: 'dsa-status' }, friendlyLabel(device.status, { active: '有效', revoked: '已撤销', expired: '已过期', pending: '待确认' }))),
              h('div', { className: 'dsa-more-meta' }, device.scopes?.map(scope => SCOPE_LABELS[scope] ?? scope).join('、'), device.expiresAt ? `到期：${formatTime(device.expiresAt)}` : '', device.lastUsedAt ? `最近使用：${formatTime(device.lastUsedAt)}` : ''),
              device.status === 'active' ? h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy, onClick: () => dispatch({ type: 'revokeDevice', id: device.id }) }, '撤销设备') : null)))
            : h('div', { className: 'dsa-workbench-empty' }, '暂无配对设备')),
        h('form', { className: 'dsa-more-section dsa-more-form', onSubmit: event => {
          event.preventDefault()
          if (!name.trim() || !scopes.length || busy) return
          return dispatch({ type: 'pairDevice', name: name.trim(), scopes, expiresInSeconds: Number(expires) })
        } },
        h('h3', null, '创建设备配对'),
        h('label', { className: 'dsa-more-field' }, '设备名称', h('input', { className: 'dsa-answer-input', value: name, 'aria-label': '设备名称', maxLength: 80, onChange: event => setName(event.target.value) })),
        h('label', { className: 'dsa-more-field' }, '有效期（秒）', h('input', { className: 'dsa-answer-input', type: 'number', min: 1, max: 31536000, value: expires, 'aria-label': '设备有效期', onChange: event => setExpires(event.target.value) })),
        ['chat', 'tasks', 'inbox', 'artifacts', 'approval'].map(scope => h('label', { key: scope, className: 'dsa-more-check' }, h('input', {
          type: 'checkbox', checked: scopes.includes(scope), onChange: event => setScopes(current => event.target.checked ? [...new Set([...current, scope])] : current.filter(value => value !== scope)),
        }), SCOPE_LABELS[scope] ?? scope)),
        h('button', { type: 'submit', className: 'dsa-chip', disabled: model.more.devices?.available !== true || busy || !name.trim() || !scopes.length }, busy ? '正在创建…' : '创建设备配对')),
        pairing ? h('div', { className: 'dsa-more-error', role: 'status' },
          '配对凭据仅显示一次，请立即复制；关闭面板后不再保留。', h('pre', { className: 'dsa-more-code' }, pairing.token)) : null)
    }

    function PlanPreviewView({ model, preview, run, busy, onPreview, onClose, showButton = true,
      approval = null, handoff = null, routerSupported = false, onApproveRun = null }) {
      if (!run && !preview) return h('div', { className: 'dsa-workbench-empty' }, '当前或最近任务中没有可预览的子任务')
      const estimate = preview?.estimate ?? {}
      const cost = estimate.cost ?? {}
      const rawTitle = run?.title ?? run?.goal ?? (typeof preview?.goal === 'object' ? preview.goal?.title : preview?.goal) ?? '任务拆解'
      const title = cleanRunTitle({ title: rawTitle, goal: rawTitle })
      const candidate = preview?.kind === 'candidate-plan-preview'
      const blocked = candidate && candidatePlanBlocked(preview)
      const missingInput = candidate && (!preview?.inputSnapshot || !Array.isArray(preview.inputSnapshot.subtasks)
        || !preview.inputSnapshot.subtasks.length || preview.inputSnapshot.goal == null
        || preview.inputSnapshot.project == null || !preview.inputSnapshot.permissionScope || !preview.inputSnapshot.runtime)
      const issues = listOf(preview?.issues)
      const blocks = issues.filter(issue => issue.severity === 'block')
      const warnings = issues.filter(issue => issue.severity !== 'block')
      const status = handoff?.state === 'submitted' ? '已提交' : blocked || missingInput ? '需要处理' : preview ? '可以运行' : '尚未预览'
      const summary = typeof preview?.goal === 'object' ? preview.goal?.description : null
      const estimateParts = [
        Number(estimate.modelCalls) > 0 ? `${estimate.modelCalls} 次模型调用` : null,
        Number(estimate.tokens?.total) > 0 ? `${estimate.tokens.total} tokens` : null,
        cost.totalMicros != null ? formatMicros(cost.totalMicros, cost.currency) : null,
      ].filter(Boolean)
      return h('section', { className: 'dsa-more-section dsa-plan-view', 'aria-label': '任务拆解' },
        h('div', { className: 'dsa-more-row-head' }, h('h3', null, title), h('span', { className: 'dsa-status', 'data-status': status }, status)),
        summary ? h('p', { className: 'dsa-plan-summary' }, plainDetailText(summary).slice(0, 280)) : null,
        blocks.length || missingInput ? h('div', { className: 'dsa-more-error', role: 'alert' },
          `暂时不能运行：${plainDetailText(blocks[0]?.message ?? '计划信息不完整').slice(0, 180)}。请调整后重新生成。`) : null,
        candidate && !blocked && !missingInput ? h('button', {
          type: 'button', className: 'dsa-chip', disabled: busy || !onApproveRun || handoff?.state === 'submitted',
          onClick: onApproveRun,
        }, busy ? '正在处理…' : handoff?.state === 'submitted' ? '已提交' : approval ? '运行已批准计划' : '批准并运行') : null,
        handoff?.state === 'awaiting-router' ? h('div', { className: 'dsa-more-error', role: 'status' },
          '计划已批准，但系统尚未确认执行方式；没有启动任务。请重试或查看技术详情。') : null,
        showButton && onPreview ? h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy, onClick: onPreview },
          busy ? '正在生成…' : preview ? '刷新任务拆解' : '查看任务拆解') : null,
        onClose && preview ? h('button', { type: 'button', className: 'dsa-linkbtn', onClick: onClose }, '收起') : null,
        estimateParts.length ? h('div', { className: 'dsa-more-meta' }, `预计：${estimateParts.join(' · ')}`) : null,
        preview ? h('details', { className: 'dsa-run-technical' },
          h('summary', null, '技术详情'),
          h('div', { className: 'dsa-run-technical-body' },
            h('div', { className: 'dsa-run-technical-meta' },
              h('span', null, `状态：${preview.status ?? '—'}`),
              candidate ? h('span', null, '候选计划') : null,
              preview.sideEffects ? h('span', null, `副作用：${preview.sideEffects}`) : null),
            preview.planDigest ? h('div', null, h('h4', null, '计划摘要'), h('pre', { className: 'dsa-run-raw' }, preview.planDigest)) : null,
            issues.length ? h('div', null, h('h4', null, '提示与警告'), issues.map((issue, index) =>
              h('div', { key: `${issue.code}:${index}`, className: 'dsa-detail-label' },
                `${issue.severity === 'block' ? '阻塞' : '警告'}：${issue.message ?? issue.code}`,
                h('div', { className: 'dsa-more-meta' }, issue.code, issue.taskId, issue.model, issue.path)))) : null,
            listOf(cost.unpriced).length ? h('div', { className: 'dsa-more-error' }, `未定价模型：${cost.unpriced.join('、')}`) : null,
            preview.permissionScope ? h('details', null, h('summary', null, '权限范围'),
              h('pre', { className: 'dsa-more-code' }, JSON.stringify(preview.permissionScope, null, 2))) : null,
            preview.runtime ? h('details', null, h('summary', null, '运行环境'),
              h('pre', { className: 'dsa-more-code' }, JSON.stringify(preview.runtime, null, 2))) : null,
            listOf(preview.dag?.tasks).length ? h('details', null, h('summary', null, '执行顺序与依赖'),
              h('div', { className: 'dsa-more-list' }, preview.dag.tasks.map(task =>
                h('div', { key: task.id, className: 'dsa-more-row' },
                  h('span', { className: 'dsa-more-row-title' }, task.title ?? task.id),
                  h('span', { className: 'dsa-more-meta' }, task.model, task.dependsOn?.length ? `依赖：${task.dependsOn.join('、')}` : '无依赖'))))) : null,
            handoff ? h('div', null, h('h4', null, '提交回执'), h('pre', { className: 'dsa-more-code' }, JSON.stringify(handoff, null, 2))) : null)) : null)
    }

    function PlanPreviewPanel({ model, dispatch }) {
      const run = model.detail?.id === model.more.planRunId ? model.detail : latestRun(model)
      const draft = model.more.planDraft ?? { goal: '', constraints: '', tasks: '', allow: 'read, write', deny: 'shell.execute, network', isolation: 'workspace', budget: '' }
      const field = (key, value) => dispatch({ type: 'updatePlanDraft', patch: { [key]: value } })
      const project = model.project?.cwd ?? run?.workspace?.base ?? run?.goalMode?.cwd
        ?? model.workbench?.projects?.[0]?.cwd ?? taskWorkspace(model, run ?? {}).cwd
      const submit = event => {
        event.preventDefault()
        const subtasks = draft.tasks.split('\n').map(line => line.trim()).filter(Boolean).map((line, index) => {
          const separator = line.search(/[|：:]/)
          return separator > 0
            ? { id: `candidate-${index + 1}`, title: line.slice(0, separator).trim(), prompt: line.slice(separator + 1).trim(), capabilities: ['analysis'] }
            : { id: `candidate-${index + 1}`, title: line.slice(0, 80), prompt: line, capabilities: ['analysis'] }
        })
        return dispatch({ type: 'previewCandidatePlan', goal: draft.goal.trim(), ...(project ? { project } : {}), subtasks,
          capabilities: ['analysis'], ...(run?.model ? { model: run.model } : {}),
          permissionScope: { tools: draft.allow.split(',').map(value => value.trim()).filter(Boolean),
            allow: draft.allow.split(',').map(value => value.trim()).filter(Boolean),
            deny: draft.deny.split(',').map(value => value.trim()).filter(Boolean), approvalMode: 'policy' },
          runtime: { cwd: project, isolation: draft.isolation, provider: 'local', mode: 'execute', platform: 'host', shell: 'host' },
          ...(draft.budget ? { budget: { maxTokens: Number(draft.budget) } } : {}) })
      }
      const auto = event => {
        event.preventDefault()
        if (model.more.planBusy || !draft.goal.trim()) return
        return dispatch({ type: 'autoCandidatePlan', goal: draft.goal.trim(), project,
          constraints: String(draft.constraints ?? '').trim() })
      }
      return h('div', null,
        h('form', { className: 'dsa-more-section dsa-more-form', onSubmit: auto },
          h('h3', null, '执行前候选计划'),
          h('label', { className: 'dsa-more-field' }, '目标', h('textarea', { className: 'dsa-answer-input', value: draft.goal,
            'aria-label': '候选计划目标', onChange: event => field('goal', event.target.value) })),
          h('label', { className: 'dsa-more-field' }, '约束（可选）', h('textarea', { className: 'dsa-answer-input', value: draft.constraints,
            placeholder: '例如：只读代码，不访问网络', 'aria-label': '候选计划约束', onChange: event => field('constraints', event.target.value) })),
          h('div', { className: 'dsa-more-meta' }, `工作区：${project ?? '未选择'}`, '自动生成后仍需你的批准才会运行。'),
          h('button', { type: 'submit', className: 'dsa-chip', disabled: model.more.planBusy || !draft.goal.trim() },
            model.more.planBusy ? '正在生成…' : '自动生成计划')),
        h('details', { className: 'dsa-more-section' },
          h('summary', null, '高级设置'),
          h('form', { className: 'dsa-more-form', onSubmit: submit },
            h('label', { className: 'dsa-more-field' }, '子任务（每行一个）', h('textarea', { className: 'dsa-answer-input', value: draft.tasks,
              placeholder: '起草：写报告\n复核：检查证据', 'aria-label': '候选计划子任务', onChange: event => field('tasks', event.target.value) })),
            h('label', { className: 'dsa-more-field' }, '允许工具', h('input', { className: 'dsa-answer-input', value: draft.allow,
              'aria-label': '候选计划允许工具', onChange: event => field('allow', event.target.value) })),
            h('label', { className: 'dsa-more-field' }, '拒绝工具', h('input', { className: 'dsa-answer-input', value: draft.deny,
              'aria-label': '候选计划拒绝工具', onChange: event => field('deny', event.target.value) })),
            h('label', { className: 'dsa-more-field' }, '隔离方式', h('input', { className: 'dsa-answer-input', value: draft.isolation,
              'aria-label': '候选计划隔离方式', onChange: event => field('isolation', event.target.value) })),
            h('label', { className: 'dsa-more-field' }, '最大 Tokens', h('input', { className: 'dsa-answer-input', type: 'number', min: 1, value: draft.budget,
              'aria-label': '候选计划最大 Tokens', onChange: event => field('budget', event.target.value) })),
            h('div', { className: 'dsa-more-meta' }, '手工预览不启动任务、不写运行状态。'),
            h('button', { type: 'submit', className: 'dsa-chip', disabled: model.more.planBusy || !draft.goal.trim() || !draft.tasks.trim() },
              model.more.planBusy ? '正在预览…' : '手工预览候选计划'))),
        h(PlanPreviewView, { model, run, preview: model.more.planPreview, busy: model.more.planBusy,
          approval: model.more.planApproval, handoff: model.more.planHandoff,
          routerSupported: model.routerPlanExecution === CANDIDATE_PLAN_ROUTER_VERSION,
          onApproveRun: () => dispatch({ type: 'approveAndRunCandidatePlan' }),
          onPreview: run ? () => dispatch({ type: 'previewPlan', runId: run.id }) : null,
          onClose: () => dispatch({ type: 'clearPlanPreview' }) }))
    }

    function CollectionPanel({ model, dispatch, panel }) {
      const data = model.more[panel]
      const labels = { notifications: '通知', capabilities: '能力', memory: '记忆', runtime: '运行时记录',
        evidence: '证据', cost: '成本', profiles: 'Agent 档案', devices: '设备', plan: '计划' }
      const items = listOf(data, 'items', 'entries', 'records')
      return h('div', null, items.length ? h('div', { className: 'dsa-more-list' }, items.map((item, index) =>
        h('div', { key: item.id ?? index, className: 'dsa-more-row' },
          h('span', { className: 'dsa-more-row-title' }, item.name ?? item.title ?? `${labels[panel] ?? '记录'} ${index + 1}`),
          h('div', { className: 'dsa-detail-label' }, item.description ?? item.body ?? ''),
          h('div', { className: 'dsa-more-meta' }, item.status, item.version))))
        : h('div', { className: 'dsa-workbench-empty' }, `暂无${labels[panel] ?? '记录'}`))
    }

    function AutomationsPanel({ model, dispatch }) {
      const [text, setText] = react.useState('')
      const more = model.more
      const rules = listOf(more.automations, 'rules', 'items')
      const draft = more.automationDraft ?? automationDraftFromRule(null)
      const editing = rules.find(rule => rule.id === more.automationEditId) ?? null
      const busy = more.busy ?? {}
      const field = (key, value) => dispatch({ type: 'updateAutomationDraft', patch: { [key]: value } })
      const toggleEvent = (event, checked) => field('events', checked
        ? [...new Set([...(draft.events ?? []), event])] : (draft.events ?? []).filter(value => value !== event))
      const edit = rule => dispatch({ type: 'editAutomation', rule })
      const fresh = () => dispatch({ type: 'newAutomation' })
      const preview = more.automationPreview
      const history = more.automationExecutions
      const triggerRows = listOf(preview?.triggerTimes).map((at, index) => h('div', { key: String(index), className: 'dsa-more-row' }, formatTime(at)))
      const errorRows = listOf(preview?.errors).map((error, index) => h('div', { key: String(index) }, [error.path || 'rule', error.message].join('：')))
      const warningRows = listOf(preview?.warnings).map((warning, index) => h('div', { key: String(index), className: 'dsa-more-row' }, warning))
      const historyRows = listOf(history?.items).map(execution => h('div', { key: execution.id, className: 'dsa-more-row' },
        h('div', { className: 'dsa-more-row-head' }, h('span', { className: 'dsa-more-row-title' }, execution.action?.prompt || '自动化执行'), h('span', { className: 'dsa-more-status' }, friendlyStatus(execution.status))),
        h('div', { className: 'dsa-more-meta' }, `规则修订 ${execution.ruleRevision}`, formatTime(execution.recordedAt ?? execution.startedAt), `模型调用 ${execution.usage?.modelCalls ?? 0}`, `Tokens ${execution.usage?.tokens ?? 0}`),
        execution.error ? h('div', { className: 'dsa-more-error' }, conciseReason(execution.error.message ?? execution.error)) : null))
      return h('div', null,
        h('form', { className: 'dsa-more-section dsa-more-form', 'aria-label': '自然语言自动化', onSubmit: event => {
          event.preventDefault()
          const description = text.trim()
          if (!description || more.busy?.['automation-from-text']) return
          return dispatch({ type: 'createAutomationFromText', text: description }).then(created => {
            if (created) setText('')
          })
        } },
          h('h3', null, '描述自动化'),
          h('label', { className: 'dsa-more-field' }, '描述自动化', h('textarea', {
            className: 'dsa-answer-input', value: text, maxLength: 8000, 'aria-label': '自动化描述',
            placeholder: '例如：每个工作日早上 9 点汇总项目进展', onChange: event => setText(event.target.value),
          })),
          h('button', { type: 'submit', className: 'dsa-chip', disabled: !text.trim() || more.busy?.['automation-from-text'] === true },
            more.busy?.['automation-from-text'] ? '正在创建…' : '自动创建规则')),
        h('details', { className: 'dsa-more-section' },
          h('summary', null, '高级设置'),
        h('section', { className: 'dsa-more-section dsa-more-editor', 'aria-label': '自动化规则编辑器' },
          h('div', { className: 'dsa-more-row-head' },
            h('h3', null, editing ? `编辑规则 · 修订 ${editing.revision}` : '新建自动化规则'),
            h('button', { type: 'button', className: 'dsa-linkbtn', onClick: fresh }, '新建')),
          h('label', { className: 'dsa-more-field' }, '规则名称', h('input', {
            className: 'dsa-answer-input', value: draft.name, maxLength: 120, 'aria-label': '规则名称', onChange: event => field('name', event.target.value),
          })),
          h('label', { className: 'dsa-more-field' }, '触发类型', h('select', {
            className: 'dsa-answer-input', value: draft.triggerType, 'aria-label': '触发类型', onChange: event => field('triggerType', event.target.value),
          }, h('option', { value: 'cron' }, 'Cron'), h('option', { value: 'every' }, '周期'), h('option', { value: 'source' }, '来源事件'))),
          draft.triggerType === 'cron' ? h(ReactFragment, null,
            h('label', { className: 'dsa-more-field' }, 'Cron 表达式', h('input', {
              className: 'dsa-answer-input', value: draft.cron, 'aria-label': 'Cron 表达式', onChange: event => field('cron', event.target.value),
            })),
            h('label', { className: 'dsa-more-field' }, '时区', h('input', {
              className: 'dsa-answer-input', value: draft.timeZone, 'aria-label': '规则时区', onChange: event => field('timeZone', event.target.value),
            }))) : null,
          draft.triggerType === 'every' ? h('label', { className: 'dsa-more-field' }, '周期（毫秒）', h('input', {
            className: 'dsa-answer-input', type: 'number', min: 60000, step: 60000, value: draft.everyMs, 'aria-label': '周期毫秒',
            onChange: event => field('everyMs', event.target.value),
          })) : null,
          draft.triggerType === 'source' ? h(ReactFragment, null,
            h('label', { className: 'dsa-more-field' }, '来源', h('input', {
              className: 'dsa-answer-input', value: draft.source, 'aria-label': '触发来源', onChange: event => field('source', event.target.value),
            })),
            h('label', { className: 'dsa-more-field' }, '事件类型（逗号分隔）', h('input', {
              className: 'dsa-answer-input', value: draft.eventTypes, 'aria-label': '来源事件类型', onChange: event => field('eventTypes', event.target.value),
            }))) : null,
          h('label', { className: 'dsa-more-field' }, '执行 Prompt', h('textarea', {
            className: 'dsa-answer-input', value: draft.prompt, maxLength: 8000, 'aria-label': '自动化 Prompt', onChange: event => field('prompt', event.target.value),
          })),
          h('label', { className: 'dsa-more-field' }, '产物相对路径', h('input', {
            className: 'dsa-answer-input', value: draft.relativePath, 'aria-label': '产物相对路径', onChange: event => field('relativePath', event.target.value),
          })),
          h('div', { className: 'dsa-more-meta' }, '通知事件'),
          AUTOMATION_EVENTS.map(event => h('label', { key: event, className: 'dsa-more-check' }, h('input', {
            type: 'checkbox', checked: (draft.events ?? []).includes(event), onChange: change => toggleEvent(event, change.target.checked),
          }), event)),
          [['maxRuns', '最大运行次数'], ['maxModelCalls', '最大模型调用'], ['maxTokens', '最大 Tokens'], ['maxCost', '最大成本（微单位）']].map(([key, label]) =>
            h('label', { key, className: 'dsa-more-field' }, label, h('input', {
              className: 'dsa-answer-input', type: 'number', min: 1, step: 1, value: draft[key], 'aria-label': label,
              onChange: event => field(key, event.target.value),
            }))),
          h('div', { className: 'dsa-more-meta' }, '预览不执行任务、不写入文件；保存后规则默认停用。'),
          h('div', { className: 'dsa-more-actions' },
            h('button', {
              type: 'button', className: 'dsa-chip', disabled: busy['automation-preview'] === true,
              onClick: () => dispatch({ type: 'previewAutomation', rule: automationRuleFromDraft(draft) }),
            }, busy['automation-preview'] ? '正在预览…' : '预览规则'),
            h(ActionButton, { model, dispatch,
              confirmKey: `automation:${editing?.id ?? 'new'}:save`, label: editing ? '保存规则' : '创建规则', confirmLabel: editing ? '确认保存' : '确认创建',
              detail: editing ? `将按修订 ${editing.revision} 保存并创建新修订。` : '确认创建这条停用的自动化规则？',
              disabled: !draft.name.trim() || !draft.prompt.trim() || !draft.relativePath.trim(),
              busy: busy[`automation:${editing?.id ?? 'new'}:save`] === true,
              onConfirm: () => dispatch({ type: 'saveAutomation', rule: automationRuleFromDraft(draft),
                id: editing?.id ?? null, expectedRevision: editing?.revision ?? null }),
            })))),
        preview ? h('section', { className: 'dsa-more-section', 'aria-label': '自动化预览' },
          h('h3', null, '规则预览'),
          h('div', { className: 'dsa-more-meta' }, `有效性：${preview.valid ? 'valid' : 'invalid'}`, `副作用：${preview.sideEffects ?? 'none'}`, `已开始执行：${preview.executionStarted === false ? '否' : '否'}`),
          h('div', { className: 'dsa-more-meta' }, '未来触发'),
          triggerRows.length ? h('div', { className: 'dsa-more-list' }, triggerRows) : h('div', { className: 'dsa-workbench-empty' }, preview.valid ? '来源触发暂无未来时间，等待匹配事件' : '修复规则后查看未来触发'),
          errorRows.length ? h('div', { className: 'dsa-more-error', role: 'alert' }, errorRows) : null,
          h('div', { className: 'dsa-more-meta' }, '警告 ' + String(warningRows.length) + ' 条'),
          warningRows.length ? h('div', { className: 'dsa-more-list' }, warningRows) : null) : null,
        more.automationActionResult ? h('section', { className: 'dsa-more-section' },
          h('h3', null, '最近操作结果'), h('pre', { className: 'dsa-more-code' }, JSON.stringify(more.automationActionResult, null, 2))) : null,
        h('section', { className: 'dsa-more-section' },
          h('h3', null, `自动化规则（${rules.length}）`),
          rules.length ? h('div', { className: 'dsa-more-list' }, rules.map(rule => {
            const key = action => `automation:${rule.id}:${action}`
            return h('article', { key: rule.id, className: 'dsa-more-row', 'data-enabled': String(rule.enabled === true) },
              h('div', { className: 'dsa-more-row-head' }, h('span', { className: 'dsa-more-row-title' }, rule.name), h('span', { className: 'dsa-more-status' }, rule.enabled ? '已启用' : '已停用')),
              h('div', { className: 'dsa-detail-label' }, rule.description || rule.action?.prompt),
              h('div', { className: 'dsa-more-meta' }, automationTriggerLabel(rule), `修订 ${rule.revision}`, rule.output?.relativePath, `通知：${(rule.notify?.events ?? []).join('、') || '无'}`),
              h('div', { className: 'dsa-more-rowactions' },
                h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => edit(rule) }, '编辑'),
                h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy[key('executions')], onClick: () => dispatch({ type: 'loadAutomationExecutions', id: rule.id }) }, busy[key('executions')] ? '正在读取…' : '执行历史'),
                h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy['automation-preview'], onClick: () => dispatch({ type: 'previewAutomation', rule }) }, '预览'),
                h(ActionButton, { model, dispatch,
                  confirmKey: key('toggle'), label: rule.enabled ? '停用' : '启用', confirmLabel: rule.enabled ? '确认停用' : '确认启用', busy: busy[key('toggle')],
                  detail: rule.enabled ? '停用后不再定时触发。' : '启用会注册宿主调度；来源规则等待事件。',
                  onConfirm: () => dispatch({ type: 'automationAction', action: 'toggle', id: rule.id, expectedRevision: rule.revision, enabled: !rule.enabled }),
                }),
                h(ActionButton, { model, dispatch,
                  confirmKey: key('run-now'), label: '立即运行', confirmLabel: '确认运行', busy: busy[key('run-now')], disabled: rule.enabled === false,
                  detail: '立即运行会提交真实任务；重复请求使用同一幂等键。',
                  onConfirm: () => dispatch({ type: 'automationAction', action: 'run-now', id: rule.id }),
                }),
                h(ActionButton, { model, dispatch,
                  confirmKey: key('remove'), label: '删除', confirmLabel: '确认删除', busy: busy[key('remove')], detail: `删除规则及修订 ${rule.revision}？此操作不可撤销。`,
                  onConfirm: () => dispatch({ type: 'automationAction', action: 'remove', id: rule.id, expectedRevision: rule.revision }),
                })))
          })) : h('div', { className: 'dsa-workbench-empty' }, '暂无自动化规则')),
        history?.ruleId ? h('section', { className: 'dsa-more-section', 'aria-label': '自动化执行历史' },
          h('div', { className: 'dsa-more-row-head' }, h('h3', null, `执行历史 · ${rules.find(rule => rule.id === history.ruleId)?.name ?? history.ruleId}`),
            h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => dispatch({ type: 'clearAutomationExecutions' }) }, '收起')),
          historyRows.length ? h('div', { className: 'dsa-more-list' }, historyRows)
            : h('div', { className: 'dsa-workbench-empty' }, '暂无执行记录')) : null)
    }

    function SharesPanel({ model, dispatch }) {
      const more = model.more
      const shares = listOf(more.shares, 'shares', 'items')
      const artifacts = availableArtifacts(model)
      const draft = more.shareDraft ?? { artifactId: '', role: 'viewer', ttlMs: 604800000 }
      const result = more.lastShare
      const share = result?.share ?? result ?? {}
      const artifactNames = new Map(artifacts.map(item => [item.shareId, item.name ?? item.path ?? item.href ?? '产物']))
      const selectedName = artifactNames.get(draft.artifactId)
      const roleLabels = { viewer: '只读', commenter: '只读并允许评论' }
      const shareIsActive = item => !item.revokedAt && (!item.expiresAt || Date.parse(item.expiresAt) > Date.now())
      const shareRows = shares.map(item => h('article', { key: item.id, className: 'dsa-more-row', 'data-enabled': String(shareIsActive(item)) },
        h('div', { className: 'dsa-more-row-head' },
          h('span', { className: 'dsa-more-row-title' }, listOf(item.artifactIds).map(id => artifactNames.get(id)).filter(Boolean).join('、') || '产物分享'),
          h('span', { className: 'dsa-more-status' }, item.revokedAt ? '已撤销' : shareIsActive(item) ? '有效' : '已过期')),
        h('div', { className: 'dsa-more-meta' }, `权限：${roleLabels[item.role] ?? '只读'}`,
          item.expiresAt ? `到期：${formatTime(item.expiresAt)}` : '', item.revokedAt ? `撤销：${formatTime(item.revokedAt)}` : ''),
        shareIsActive(item) ? h(ActionButton, { model, dispatch,
          confirmKey: `share:${item.id}:remove`, label: '撤销分享', confirmLabel: '确认撤销', busy: more.busy?.[`share:${item.id}:remove`] === true,
          detail: '撤销后现有令牌立即失效。', onConfirm: () => dispatch({ type: 'removeShare', id: item.id }),
        }) : null))
      return h('div', null,
        h('section', { className: 'dsa-more-section dsa-more-editor', 'aria-label': '创建分享' },
          h('h3', null, '分享当前产物'),
          artifacts.length ? h(ReactFragment, null,
            h('label', { className: 'dsa-more-field' }, '当前产物', h('select', {
              className: 'dsa-answer-input', value: draft.artifactId, 'aria-label': '分享产物',
              onChange: event => dispatch({ type: 'updateShareDraft', patch: { artifactId: event.target.value } }),
            }, h('option', { value: '' }, '请选择产物'), artifacts.map(item =>
              h('option', { key: item.shareId, value: item.shareId }, artifactNames.get(item.shareId))))),
            h('label', { className: 'dsa-more-field' }, '分享权限', h('select', {
              className: 'dsa-answer-input', value: draft.role, 'aria-label': '分享权限',
              onChange: event => dispatch({ type: 'updateShareDraft', patch: { role: event.target.value } }),
            }, h('option', { value: 'viewer' }, '只读'), h('option', { value: 'commenter' }, '只读并允许评论'))),
            h('label', { className: 'dsa-more-field' }, '有效期', h('select', {
              className: 'dsa-answer-input', value: draft.ttlMs, 'aria-label': '分享有效期',
              onChange: event => dispatch({ type: 'updateShareDraft', patch: { ttlMs: Number(event.target.value) } }),
            }, h('option', { value: 86400000 }, '1 天'), h('option', { value: 604800000 }, '7 天'), h('option', { value: 2592000000 }, '30 天'))),
            h('div', { className: 'dsa-more-meta' }, '访问令牌仅显示一次；持有者可在有效期内读取明确选中的产物。'),
            h(ActionButton, { model, dispatch,
              confirmKey: `share:create:${draft.artifactId}`, label: '创建分享', confirmLabel: '确认创建', busy: more.shareBusy === true, disabled: !draft.artifactId,
              detail: `确认分享${selectedName ? `「${selectedName}」` : '所选产物'}？`, onConfirm: () => dispatch({ type: 'shareArtifact', ...draft }),
            }))
            : h('div', { className: 'dsa-workbench-empty' }, '当前没有可分享的产物，请先打开一个产物。')),
        result ? h('section', { className: 'dsa-more-section', 'aria-label': '分享结果' },
          h('h3', null, '分享已创建'),
          h('div', { className: 'dsa-more-meta' }, `权限：${roleLabels[share.role] ?? '只读'}`, share.expiresAt ? `到期：${formatTime(share.expiresAt)}` : ''),
          h('div', { className: 'dsa-more-field' }, '访问令牌', h('pre', { className: 'dsa-more-code dsa-more-token' }, result.token ?? share.token ?? '仅创建时显示')),
          h('div', { className: 'dsa-more-field' }, '分享链接', h('pre', { className: 'dsa-more-code dsa-more-token' }, shareUrlOf(result) || '链接暂不可用')),
          h('div', { className: 'dsa-more-meta' }, '请立即复制；关闭或刷新后令牌无法再次读取。')) : null,
        h('section', { className: 'dsa-more-section' },
          h('h3', null, shares.length ? `分享列表（${shares.length}）` : '分享列表'),
          shareRows.length ? h('div', { className: 'dsa-more-list' }, shareRows)
            : h('div', { className: 'dsa-workbench-empty' }, '暂无分享')))
    }

    function MarketPanel({ model, dispatch }) {
      const more = model.more
      const data = more.market ?? {}
      const items = listOf(data, 'items', 'entries')
      const query = more.marketQuery ?? ''
      const sourceDirectory = more.marketImport?.sourceDirectory ?? ''
      const enabled = more.marketImport?.enabled === true
      const detail = more.marketDetail
      const handoff = more.marketHandoff
      const imported = more.marketImport
      const busy = more.busy ?? {}
      const marketKey = item => `${item.kind}:${item.name}:${item.version}`
      const focusMarketItem = key => {
        const focus = () => [...document.querySelectorAll('[data-market-key]')].find(node => node.dataset.marketKey === key)?.focus?.()
        if (typeof requestAnimationFrame === 'function' && typeof document !== 'undefined') requestAnimationFrame(focus)
        else if (typeof document !== 'undefined') focus()
      }
      return h('div', null,
        h('form', { className: 'dsa-more-section dsa-more-form', onSubmit: event => {
          event.preventDefault()
          return dispatch({ type: 'searchMarket', query: query.trim() })
        } },
        h('h3', null, '搜索市场'),
        h('div', { className: 'dsa-more-actions' },
          h('input', { type: 'search', className: 'dsa-answer-input', value: query, maxLength: 200, 'aria-label': '搜索市场', placeholder: '插件或 Skill 名称', onChange: event => dispatch({ type: 'updateMarketQuery', query: event.target.value }) }),
          h('button', { type: 'submit', className: 'dsa-chip', disabled: busy.market === true }, busy.market ? '正在搜索…' : '搜索')),
        h('div', { className: 'dsa-more-meta' }, `注册表：${data.registry ?? '—'}`, '仅展示签名与宿主版本已验证的项目')),
        detail ? h('section', { className: 'dsa-more-section', 'aria-label': '市场详情' },
          h('div', { className: 'dsa-more-row-head' }, h('h3', null, detail.displayName ?? detail.name), h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => {
            dispatch({ type: 'clearMarketDetail' })
            focusMarketItem(marketKey(detail))
          } }, '返回列表')),
          h('div', { className: 'dsa-detail-label' }, detail.description),
          h('div', { className: 'dsa-more-meta' }, friendlyLabel(detail.kind, { plugin: '插件', skill: 'Skill' }), detail.version, `签名：${detail.signature?.verified ? '已验证' : '未验证'}`, `Node：${detail.engines?.node ?? '—'}`, `DSH：${detail.engines?.dsh ?? '—'}`),
          h('details', { className: 'dsa-more-technical' }, h('summary', null, '来源详情'),
            h('div', { className: 'dsa-more-meta' }, `commit：${detail.commit ?? '—'}`, `sha256：${detail.sha256 ?? '—'}`)),
          h('div', { className: 'dsa-more-meta' }, detail.disabledReason ?? ''),
          h(ActionButton, { model, dispatch,
            confirmKey: `market:${detail.name}:install-handoff`, label: '生成安装交接', confirmLabel: '确认生成', busy: busy['market:install-handoff'] === true,
            detail: '只生成安装交接与命令，不下载、不安装、不执行。',
            onConfirm: () => dispatch({ type: 'marketHandoff', item: detail, enabled: true }),
          })) : null,
        h('section', { className: 'dsa-more-section' },
          h('h3', null, items.length ? `市场项目（${items.length}）` : '市场项目'),
          items.length ? h('div', { className: 'dsa-more-list' }, items.map(item =>
            h('button', { key: marketKey(item), 'data-market-key': marketKey(item), type: 'button', className: 'dsa-more-row', onClick: () => dispatch({ type: 'marketDetail', item }) },
              h('span', { className: 'dsa-more-row-title' }, item.displayName ?? item.name),
              h('span', { className: 'dsa-detail-label' }, item.description),
              h('span', { className: 'dsa-more-meta' }, friendlyLabel(item.kind, { plugin: '插件', skill: 'Skill' }), item.version, item.signature?.verified ? '签名已验证' : '签名未验证'))))
            : h('div', { className: 'dsa-workbench-empty' }, query ? '没有匹配的市场项目' : '暂无市场项目')),
        h('section', { className: 'dsa-more-section dsa-more-editor', 'aria-label': '本地 Skill 导入' },
          h('h3', null, '导入本地 Skill'),
          h('label', { className: 'dsa-more-field' }, '本地绝对路径', h('input', {
            className: 'dsa-answer-input', value: sourceDirectory, 'aria-label': '本地 Skill 绝对路径', placeholder: 'D:\\path\\to\\skill',
            onChange: event => dispatch({ type: 'updateMarketImport', patch: { sourceDirectory: event.target.value } }),
          })),
          h('label', { className: 'dsa-more-check' }, h('input', { type: 'checkbox', checked: enabled, onChange: event => dispatch({ type: 'updateMarketImport', patch: { enabled: event.target.checked } }) }), '导入后启用（仍不会自动执行）'),
          h('div', { className: 'dsa-more-meta' }, '仅复制文档与惰性资源；拒绝脚本、符号链接和路径穿越，不覆盖已有 Skill。'),
          h(ActionButton, { model, dispatch,
            confirmKey: 'market:import', label: '导入 Skill', confirmLabel: '确认导入', busy: busy['market:import'] === true, disabled: !sourceDirectory.trim(),
            detail: `确认从 ${sourceDirectory || '所选目录'} 导入？`, onConfirm: () => dispatch({ type: 'importMarketSkill', sourceDirectory: sourceDirectory.trim(), enabled }),
          })),
        imported ? h('section', { className: 'dsa-more-section', 'aria-label': 'Skill 导入结果' },
          h('h3', null, `已导入：${imported.name}`), h('div', { className: 'dsa-detail-label' }, imported.description),
          h('div', { className: 'dsa-more-meta' }, friendlyStatus(imported.status), imported.enabled ? '已启用' : '已停用', friendlyLabel(imported.execution, { 'never-automatic': '不自动执行', manual: '手动执行' }, '按策略执行')),
          h('details', { className: 'dsa-more-technical' }, h('summary', null, '导入详情'),
            h('div', { className: 'dsa-more-meta' }, imported.directory, `文件：${listOf(imported.files).length}`, `字节：${imported.totalBytes ?? 0}`))) : null,
        handoff ? h('section', { className: 'dsa-more-section', 'aria-label': '安装交接' },
          h('h3', null, '安装交接（未执行）'),
          h('div', { className: 'dsa-more-meta' }, `已安装：${handoff.installed === true ? '是' : handoff.installed === false ? '否' : '未知'}`, `已执行：${handoff.executed === true ? '是' : handoff.executed === false ? '否' : '未知'}`),
          h('div', { className: 'dsa-more-field' }, '宿主安装命令', h('pre', { className: 'dsa-more-code dsa-more-token' }, marketInstallCommand(handoff))),
          h('div', { className: 'dsa-more-error' }, handoff.message ?? '宿主尚未提供安装 API；没有下载、安装或执行任何内容。'),
          h('pre', { className: 'dsa-more-code' }, JSON.stringify(handoff.handoff ?? handoff, null, 2))) : null)
    }

    function CloudWorkerPanel({ model, dispatch }) {
      const more = model.more
      const data = more.cloudWorker ?? {}
      const draft = more.cloudDraft ?? cloudDraftFromModel(model)
      const busy = more.busy ?? {}
      const field = (key, value) => dispatch({ type: 'updateCloudWorkerDraft', patch: { [key]: value } })
      const workers = listOf(more.cloudWorker, 'jobs', 'workers')
      const result = more.cloudActionResult
      const cloudAvailable = data.available === true
      const taskTitle = runId => {
        const run = (model.workbench?.runs ?? []).find(item => item.id === runId) ?? (model.runs ?? []).find(item => item.id === runId)
        return run ? cleanRunTitle(run) : '云端任务'
      }
      const workerRows = workers.map(worker => {
        const key = action => `cloud-worker:${worker.workerId}:${action}`
        return h('article', { key: worker.workerId, className: 'dsa-more-row' },
          h('div', { className: 'dsa-more-row-head' },
            h('span', { className: 'dsa-more-row-title' }, taskTitle(worker.runId)),
            h('span', { className: 'dsa-more-status' }, friendlyStatus(worker.state ?? worker.status ?? 'submitted')),
          h('div', { className: 'dsa-more-meta' }, worker.submittedAt ? formatTime(worker.submittedAt) : ''),
          h('div', { className: 'dsa-more-rowactions' },
            h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy[key('snapshot')],
              onClick: () => dispatch({ type: 'cloudWorkerAction', action: 'snapshot', workerId: worker.workerId }) },
            busy[key('snapshot')] ? '正在查询…' : '刷新快照'),
            h(ActionButton, { model, dispatch,
              confirmKey: key('cancel'), label: '取消 Worker', confirmLabel: '确认取消', busy: busy[key('cancel')],
              disabled: ['succeeded', 'failed', 'stopped', 'timed_out'].includes(worker.state),
              detail: '取消是异步请求，不代表远端已经停止。',
              onConfirm: () => dispatch({ type: 'cloudWorkerAction', action: 'cancel', workerId: worker.workerId, idempotencyKey: `cancel:${worker.workerId}` }),
            }),
            h(ActionButton, { model, dispatch,
              confirmKey: key('finalize'), label: '完成产物', confirmLabel: '确认完成', busy: busy[key('finalize')],
              disabled: worker.state !== 'succeeded',
              detail: '校验远端产物清单的大小与 SHA-256 后完成交付。',
              onConfirm: () => dispatch({ type: 'cloudWorkerAction', action: 'finalize', workerId: worker.workerId, idempotencyKey: `finalize:${worker.workerId}` }),
            }))))
      })
      const manifestRows = listOf(result?.manifest?.entries).map(entry => h('div', { key: entry.path, className: 'dsa-more-row' },
        h('span', { className: 'dsa-more-row-title' }, entry.path),
        h('span', { className: 'dsa-more-meta' }, `${entry.size} bytes`, entry.sha256)))
      const fields = [
        ['runId', '运行 ID', 'text'], ['subtaskId', '子任务 ID', 'text'], ['attempt', '尝试次数', 'number'],
        ['repoSnapshot', '仓库快照引用', 'text'], ['prompt', '任务 Prompt', 'textarea'], ['modelProvider', '模型提供方', 'text'],
        ['modelRef', '模型引用', 'text'], ['toolAllow', '允许工具（逗号分隔）', 'text'], ['checkpointRef', '检查点引用', 'text'],
        ['maxTokens', '最大 Tokens', 'number'], ['maxCostUsd', '最大成本（USD）', 'number'],
        ['maxWallSeconds', '最长墙钟秒数', 'number'], ['maxToolCalls', '最大工具调用', 'number'],
        ['deadline', '截止时间', 'datetime-local'], ['idempotencyKey', '幂等键（可选）', 'text'],
      ]
      return h('div', null,
        h('section', { className: 'dsa-more-section' },
          h('h3', null, '云端 Worker 状态'),
          h('div', { className: 'dsa-more-meta' }, cloudAvailable ? '服务可用' : data.available === false ? '服务不可用' : '服务状态尚未确认',
            `提供方：${data.provider ?? '—'}`, `模型：${data.model ?? '—'}`, `活跃任务：${data.active ?? 0}`),
          data.endpoint ? h('details', { className: 'dsa-more-technical' }, h('summary', null, '连接详情'),
            h('div', { className: 'dsa-more-meta' }, data.endpoint),
            h('div', { className: 'dsa-more-meta' }, `协议：${data.capabilities?.protocol ?? '—'}`,
              `取消：${friendlyLabel(data.capabilities?.cancellation, { supported: '支持', unsupported: '不支持', asynchronous: '异步' })}`,
              `产物：${friendlyLabel(data.capabilities?.artifactDigest, { supported: '支持', unsupported: '不支持', sha256: 'SHA-256' })}`)) : null,
          h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy['cloud-worker:status'],
            onClick: () => dispatch({ type: 'refreshCloudWorker' }) }, busy['cloud-worker:status'] ? '正在刷新…' : '刷新状态')),
        h('section', { className: 'dsa-more-section dsa-more-editor', 'aria-label': '提交云端任务' },
          h('h3', null, '提交当前任务'),
          h('div', { className: 'dsa-more-meta' }, model.detail?.id
            ? `当前任务：${cleanRunTitle(model.detail)}` : '未打开任务时使用最近一次运行'),
          fields.map(([key, label, type]) => h('label', { key, className: 'dsa-more-field' }, label,
            h(type === 'textarea' ? 'textarea' : 'input', {
              className: 'dsa-answer-input', type: type === 'textarea' ? undefined : type, value: draft[key] ?? '', 'aria-label': label,
              min: type === 'number' ? 0 : undefined, onChange: event => field(key, event.target.value),
            }))),
          h('label', { className: 'dsa-more-field' }, '审批模式', h('select', {
            className: 'dsa-answer-input', value: draft.approvalMode, 'aria-label': '云端审批模式',
            onChange: event => field('approvalMode', event.target.value),
          }, h('option', { value: 'manual' }, '人工审批'), h('option', { value: 'policy' }, '策略审批'),
            h('option', { value: 'never' }, '无需审批'))),
          h('div', { className: 'dsa-more-meta' }, '凭据只能由服务端持有；此处不接收令牌。相同运行、子任务、尝试与幂等键不会重复提交。'),
          h(ActionButton, { model, dispatch,
            confirmKey: 'cloud-worker:submit', label: '提交云端任务', confirmLabel: '确认提交',
            busy: busy['cloud-worker:submit'] === true,
            disabled: !cloudAvailable || !draft.runId || !draft.subtaskId || !draft.prompt?.trim(),
            detail: '确认把当前工作规格提交到远端 Worker？',
            onConfirm: () => dispatch({ type: 'submitCloudWorker', workSpec: cloudWorkSpecFromDraft(model, draft),
              idempotencyKey: draft.idempotencyKey.trim() || undefined }),
          })),
        h('section', { className: 'dsa-more-section' },
          h('h3', null, workers.length ? `Worker 列表（${workers.length}）` : 'Worker 列表'),
          h('div', { className: 'dsa-more-meta' }, '服务端持久化任务列表；重启后仍可查询快照、取消和完成产物。'),
          h('div', { className: 'dsa-more-actions' },
            h('input', { className: 'dsa-answer-input', value: more.cloudWorkerId ?? '', 'aria-label': 'Worker ID',
              placeholder: '已知 Worker ID', onChange: event => dispatch({ type: 'updateCloudWorkerId', workerId: event.target.value }) }),
            h('button', { type: 'button', className: 'dsa-linkbtn',
              disabled: !more.cloudWorkerId?.trim() || busy[`cloud-worker:${more.cloudWorkerId}:snapshot`],
              onClick: () => dispatch({ type: 'cloudWorkerAction', action: 'snapshot', workerId: more.cloudWorkerId.trim() }) }, '查询快照')),
          workerRows.length ? h('div', { className: 'dsa-more-list' }, workerRows)
            : h('div', { className: 'dsa-workbench-empty' }, '暂无云端 Worker')),
        result ? h('section', { className: 'dsa-more-section', 'aria-label': '云端操作结果' },
          h('h3', null, '最近操作结果'),
          h('div', { className: 'dsa-more-meta' }, taskTitle(result.runId), friendlyStatus(result.state ?? result.status),
            result.artifactId ? '产物已生成' : '', result.finalizedAt ? formatTime(result.finalizedAt) : ''),
          manifestRows.length ? h('div', { className: 'dsa-more-list' }, manifestRows) : null,
          h('pre', { className: 'dsa-more-code' }, JSON.stringify(result.manifest
            ? { ...result, manifest: { ...result.manifest, entries: result.manifest.entries?.map(({ content, ...entry }) => entry) } }
            : result, null, 2))) : null)
    }

    function Rail(props) {
      const { model } = props
      const { workerSession, preview, detail } = model
      const detailPending = model.detailBusy || Boolean(model.detailError) || Boolean(model.detailTarget && !detail)
      const showDetail = Boolean(detail || detailPending || workerSession || preview)
      const activeView = props.view
      const back = workerSession ? props.onCloseWorker : preview ? props.onClosePreview : showDetail ? props.onCloseRun : null
      const title = workerSession?.title || (preview ? artifactDisplayName(preview.item, detail) : '') || (detail ? cleanRunTitle(detail)
        : model.detailError ? '任务加载失败' : '正在打开任务')
      const tab = RAIL_TABS.find(entry => entry.id === activeView) ?? RAIL_TABS[0]
      const detailHeadRef = react.useRef(null)
      const focusTab = react.useRef(null)
      const railRef = react.useRef(null)
      const [narrow, setNarrow] = react.useState(false)
      react.useEffect(() => {
        const rail = railRef.current
        const shell = rail?.parentElement
        if (!shell) return undefined
        const measure = () => setNarrow(shell.clientWidth <= 820)
        measure()
        if (typeof ResizeObserver === 'undefined') return undefined
        const observer = new ResizeObserver(measure)
        observer.observe(shell)
        return () => observer.disconnect()
      }, [])
      react.useEffect(() => {
        if (!narrow) return undefined
        const rail = railRef.current
        const previous = document.activeElement
        const background = [document.querySelector('.dsa-main'), document.querySelector('.dsa-header')].filter(Boolean)
        background.forEach(node => node.setAttribute('inert', ''))
        const frame = requestAnimationFrame(() => {
          const initial = rail?.querySelector('.dsa-rail-detail-head button') ?? rail?.querySelector('[role="tab"][aria-selected="true"]')
          initial?.focus?.()
        })
        const trap = event => {
          if (event.key === 'Escape') {
            event.preventDefault()
            props.onClose()
            return
          }
          if (event.key !== 'Tab') return
          const items = [...rail.querySelectorAll('button:not([disabled]),[href],summary,input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
            .filter(node => node.getClientRects().length > 0)
          if (!items.length) return
          const first = items[0]
          const last = items[items.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }
        rail?.addEventListener('keydown', trap)
        return () => {
          cancelAnimationFrame(frame)
          rail?.removeEventListener('keydown', trap)
          background.forEach(node => node.removeAttribute('inert'))
          if (previous?.isConnected) previous.focus?.()
        }
      }, [narrow])
      react.useEffect(() => {
        if (typeof document === 'undefined') return
        const active = document.activeElement
        if (active !== document.body && !(railRef.current?.contains(active) && active.getClientRects().length === 0)) return
        const target = narrow
          ? showDetail ? detailHeadRef.current?.querySelector('button') : document.getElementById(`dsa-tab-${activeView}`)
          : showDetail ? detailHeadRef.current : document.getElementById(`dsa-rail-${activeView}`)
        target?.focus?.()
      }, [activeView, detail?.id, detailPending, model.detailTarget?.runId, workerSession?.id, preview?.url, narrow])
      react.useEffect(() => {
        if (!focusTab.current) return
        document.getElementById(`dsa-tab-${focusTab.current}`)?.focus?.()
        focusTab.current = null
      }, [activeView])
      return h('aside', { id: 'dsa-workbench', ref: railRef, className: 'dsa-workbench',
        role: narrow ? 'dialog' : undefined, 'aria-modal': narrow ? true : undefined, 'aria-label': '超级智能体工作台' },
        h('nav', { className: 'dsa-workbench-tabs', role: 'tablist', 'aria-label': '工作台页签',
          onKeyDown: event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
            const index = RAIL_TABS.findIndex(entry => entry.id === activeView)
            if (index < 0) return
            event.preventDefault()
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? RAIL_TABS.length - 1
              : event.key === 'ArrowRight' ? (index + 1) % RAIL_TABS.length : (index - 1 + RAIL_TABS.length) % RAIL_TABS.length
            focusTab.current = RAIL_TABS[next].id
            props.onView(RAIL_TABS[next].id)
          },
        }, RAIL_TABS.map(entry => h('button', {
            key: entry.id, id: `dsa-tab-${entry.id}`, type: 'button', className: 'dsa-workbench-tab', role: 'tab',
            'aria-selected': activeView === entry.id, 'aria-controls': `dsa-rail-${entry.id}`,
            tabIndex: activeView === entry.id ? 0 : -1,
            onClick: () => props.onView(entry.id),
          }, entry.label))),
        showDetail ? h('div', { className: 'dsa-rail-detail-head', ref: detailHeadRef, tabIndex: -1 },
          back ? h(IconButton, { icon: 'back', label: workerSession ? '返回任务详情' : `返回${tab.label}`, onClick: back }) : null,
          h('h2', null, title)) : null,
        h('div', { id: 'dsa-rail-tasks', role: 'tabpanel', tabIndex: -1, 'aria-labelledby': `dsa-tab-tasks`, hidden: activeView !== 'tasks' || showDetail },
          h(TaskList, { ...props, hidden: activeView !== 'tasks' || showDetail })),
        h('div', { id: 'dsa-rail-more', role: 'tabpanel', tabIndex: -1, 'aria-labelledby': `dsa-tab-more`, hidden: activeView !== 'more' || showDetail },
          activeView === 'more' && !showDetail ? props.more : null),
        detail ? props.detail : detailPending ? h('div', {
          className: 'dsa-workbench-scroll loading-stale', role: 'status', 'aria-busy': model.detailBusy ? 'true' : undefined,
        },
          model.detailBusy ? h('div', { className: 'dsa-detail-skeleton', 'aria-label': '正在加载任务详情' },
            h('span'), h('span'), h('span'), h('span'))
            : h('div', { className: 'dsa-workbench-empty', role: 'alert' },
              model.detailError || '任务暂时无法打开',
              h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => props.onRetryRun?.() }, '重试'))) : null)
    }

    function taskRank(task) {
      if (task.status === 'needs-decision' || task.attention?.length) return 0
      if (ACTIVE_RUN.has(task.status)) return 1
      return 2
    }

    function TaskList({ model, onOpen, onGoal, onGoalAction, onReply, onArtifact, onRecord, onBind, onUnbind, hidden, autoOpenRef }) {
      const [search, setSearch] = react.useState('')
      const [results, setResults] = react.useState(null)
      const query = search.trim()
      react.useEffect(() => {
        if (!query) return undefined
        let alive = true
        const timer = setTimeout(async () => {
          try {
            const data = await call(`/workbench?scope=global&q=${encodeURIComponent(query)}`)
            if (alive) setResults({ query, data })
          } catch (error) {
            if (alive) setResults({ query, error: friendlyError(error).message })
          }
        }, 200)
        return () => { alive = false; clearTimeout(timer) }
      }, [query])
      const result = results?.query === query ? results : null
      const bench = query ? result?.data : model.workbench
      const focused = query ? null : model.focusedBench
      const runs = new Map([...(focused?.runs ?? []), ...(bench?.runs ?? [])].map(run => [run.id, run]))
      const goals = new Map([...(focused?.goals ?? []), ...(bench?.goals ?? [])].map(goal => [goal.id, goal]))
      const source = bench?.sessionProjects ?? focused?.sessionProjects ?? {}
      const nameFor = task => source[task.ownerSessionId ?? task.parentSessionId]?.name
      const cwdFor = task => source[task.ownerSessionId ?? task.parentSessionId]?.cwd ?? null
      const tasks = [...goals.values(), ...[...runs.values()].filter(run => !goals.has(run.goalId)
        && !(run.origin?.kind === 'long-goal' && goals.has(run.origin.goalId))
        && ![...goals.values()].some(goal => goal.phases?.some(phase => phase.runId === run.id)))]
      tasks.sort((left, right) => taskRank(left) - taskRank(right)
        || (Date.parse(right.createdAt) || 0) - (Date.parse(left.createdAt) || 0))
      const autoCandidate = tasks.length === 1 ? tasks[0] : tasks.find(task => taskRank(task) < 2)
      const autoKey = autoCandidate ? `${tasks.length === 1 ? 'single' : 'attention'}:${autoCandidate.id}` : ''
      const autoState = autoOpenRef.current ??= { handled: new Set(), collapsed: new Set() }
      react.useEffect(() => {
        if (query || !autoCandidate || autoState.collapsed.has(autoCandidate.id)) return
        if (model.selectedGoalId) {
          if (model.selectedGoalId === autoCandidate.id || tasks.length === 1) {
            autoState.handled.add(autoKey)
            if (model.selectedGoalId !== autoCandidate.id) onGoal(autoCandidate.id)
          }
          return
        }
        if (autoState.handled.has(autoKey)) return
        autoState.handled.add(autoKey)
        if (goals.has(autoCandidate.id)) onGoal(autoCandidate.id)
        else onOpen(autoCandidate.id, autoCandidate.parentSessionId ?? autoCandidate.ownerSessionId)
      }, [query, autoKey, model.selectedGoalId])
      return h('div', { className: 'dsa-workbench-scroll dsa-task-list', 'aria-label': '任务列表', hidden },
        h('input', {
          type: 'search', className: 'dsa-task-search dsa-answer-input', value: search,
          'aria-label': '搜索任务与交付', placeholder: '搜索任务与交付', onChange: event => setSearch(event.target.value),
        }),
        tasks.length === 0 ? h('div', { className: 'dsa-workbench-empty' },
          result?.error ?? (bench ? query ? '没有找到匹配的任务' : '暂无任务' : '正在读取任务…')) : null,
        tasks.map(task => goals.has(task.id)
          ? h(GoalCard, {
            key: task.id, goal: task, project: nameFor(task), projectCwd: cwdFor(task), model, runs,
            bindings: (model.sourceBindings ?? []).filter(item => item.taskId === task.id && item.project === cwdFor(task) && !item.revokedAt),
            onOpen, onToggle: goalId => {
              if (goalId) autoState.collapsed.delete(task.id)
              else if (model.selectedGoalId === task.id) autoState.collapsed.add(task.id)
              onGoal(goalId)
            }, onAction: onGoalAction, onReply, onArtifact, onRecord,
            onBind: onBind ? payload => onBind(task.id, payload) : undefined,
            onUnbind: onUnbind ? item => onUnbind(item) : undefined,
          })
          : h('section', { key: task.id, 'aria-label': task.goal },
            h(TaskRow, { task, project: nameFor(task), onClick: () => onOpen(task.id, task.parentSessionId ?? task.ownerSessionId) }),
            h(TaskLinks, { run: task, onReply, onArtifact }))))
    }

    function WorkspaceSuggestionCard({ suggestion, onUse, onChange }) {
      const project = suggestion?.project ?? suggestion
      const cwd = project?.cwd ?? project?.path
      if (!cwd) return null
      return h('section', { className: 'dsa-workspace-suggestion', 'aria-label': '工作区建议' },
        h('div', { className: 'dsa-workspace-suggestion-head' },
          h('strong', null, `推荐工作区：${project?.name ?? cwd}`)),
        h('p', null, suggestion?.reason ?? '根据当前任务，建议使用这个工作区。'),
        h('div', { className: 'dsa-workspace-suggestion-actions' },
          h('button', { type: 'button', className: 'dsa-chip', onClick: () => onUse({ cwd, name: project?.name }) }, '使用推荐'),
          h('button', { type: 'button', className: 'dsa-linkbtn', onClick: onChange }, '更改')))
    }

    function WorkspacePicker({ workbench, project, onSelect, onAdd, onPick, anchorRef }) {
      const [draft, setDraft] = react.useState(null)
      const [position, setPosition] = react.useState(null)
      const pickerRef = react.useRef(null)
      react.useEffect(() => {
        if (position) pickerRef.current?.querySelector('[data-current="true"]')?.focus?.()
      }, [position])
      react.useEffect(() => {
        const anchor = anchorRef.current
        const viewport = anchor?.closest('.dsa-main')
        if (!viewport) return undefined
        const measure = () => {
          const bounds = viewport.getBoundingClientRect()
          const composer = anchor.getBoundingClientRect()
          const above = Math.floor(composer.top - bounds.top - 8)
          const below = Math.floor(bounds.bottom - composer.bottom - 8)
          const room = Math.max(above, below)
          const placement = room < 120 ? 'overlay' : below > above ? 'below' : 'above'
          const maxHeight = Math.min(400, Math.max(24, placement === 'overlay' ? viewport.clientHeight - 8 : room))
          const top = placement === 'overlay' ? Math.round(bounds.top - composer.top + 4) : null
          setPosition(prior => prior?.placement === placement && prior.maxHeight === maxHeight && prior.top === top
            ? prior : { placement, maxHeight, top })
        }
        const observer = new ResizeObserver(measure)
        observer.observe(anchor)
        observer.observe(viewport)
        viewport.addEventListener('scroll', measure, { passive: true })
        measure()
        return () => {
          observer.disconnect()
          viewport.removeEventListener('scroll', measure)
        }
      }, [anchorRef])
      const choose = (entry, label) => h('button', {
        key: entry?.cwd ?? 'global', type: 'button', className: 'dsa-rowitem',
        'data-current': (entry?.cwd ?? null) === (project?.cwd ?? null),
        title: entry?.cwd ?? label, onClick: () => onSelect(entry),
      }, h(Icon, { of: entry ? 'folder' : 'spark', size: 16 }), h('span', { className: 'dsa-rowtitle' }, label))
      const style = position ? {
        maxHeight: position.maxHeight,
        ...(position.placement !== 'above' ? {
          bottom: 'auto', top: position.top ?? 'calc(100% + 4px)',
        } : {}),
      } : { visibility: 'hidden' }
      return h('div', { ref: pickerRef, className: 'dsa-workspace-picker', role: 'dialog', 'aria-label': '工作区', style },
        h('nav', { className: 'dsa-project-nav', 'aria-label': '工作区列表' },
          choose(null, '默认工作区'), (workbench?.projects ?? []).map(entry => choose(entry, entry.name))),
        h('div', { className: 'dsa-picker-actions' },
          workbench?.canPickProject ? h('button', { type: 'button', className: 'dsa-linkbtn', onClick: onPick }, '选择文件夹') : null,
          h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => setDraft(value => value === null ? '' : null) }, '输入路径')),
        draft !== null ? h('form', { className: 'dsa-project-add', onSubmit: async event => {
          event.preventDefault()
          if (draft.trim() && await onAdd(draft.trim())) setDraft(null)
        } }, h(Input ?? 'input', {
          className: 'dsa-answer-input', value: draft, autoFocus: true,
          'aria-label': '工作区文件夹绝对路径', placeholder: '工作区文件夹绝对路径', onChange: event => setDraft(event.target.value),
        }), h('button', { type: 'submit', className: 'dsa-linkbtn', disabled: !draft.trim() }, '添加工作区')) : null)
    }

    /** Artifacts are whatever the run report links to, same rule as the console page. */
    function artifactsOf(run) {
      const report = typeof run?.report === 'string' ? run.report : ''
      const found = (run.artifacts ?? []).filter(item => item.href).map(item => ({ ...item, runId: run.id }))
      const pattern = /\[([^\]\n]{1,80})\]\(<?([^)>\n]+)>?\)/g
      let match = pattern.exec(report)
      while (match) {
        const href = match[2].trim()
        if (href && !/^[a-z][a-z0-9+.-]*:\/\//i.test(href) && !href.startsWith('#')) {
          if (!found.some(item => item.href === href)) found.push({ name: match[1].trim(), href, runId: run.id })
        }
        if (found.length >= 20) break
        match = pattern.exec(report)
      }
      return found
    }


    const ACTIVE_RUN = new Set(['queued', 'planning', 'running', 'aggregating'])
    const TERMINAL = new Set(['completed', 'partial', 'failed', 'stopped', 'budget-stopped', 'cancelled', 'interrupted', 'skipped'])

    /** Host StateDot semantics: amber attention, spinner, green done, red failure. */
    function statusDot(waiting, status) {
      if (waiting || status === 'needs-decision') return 'warning'
      if (ACTIVE_RUN.has(status) || status === 'verifying') return 'ongoing'
      if (status === 'completed' || status === 'partial') return 'done'
      if (['failed', 'cancelled', 'stopped', 'interrupted', 'budget-stopped'].includes(status)) return 'error'
      return 'idle'
    }

    function InstructionForm({ run, onInstruct }) {
      const [text, setText] = react.useState('')
      const [target, setTarget] = react.useState('')
      const [busy, setBusy] = react.useState(false)
      const workers = (run.subtasks ?? []).filter(item => item.status === 'running' && item.childId)
      const targetAvailable = target === '' || workers.some(item => String(item.index) === target)
      const canSend = ACTIVE_RUN.has(run.status) || run.status === 'interrupted'
      const receipts = [...(run.instructions ?? []), ...(run.followups ?? [])]
      const receiptLabels = { pending: '待读取', applied: '已进入执行上下文', missed: '未应用', failed: '发送失败' }
      return h('div', { className: 'dsa-detail-sec' },
        canSend ? h('form', {
          className: 'dsa-instruction',
          onSubmit: async event => {
            event.preventDefault()
            if (busy || !text.trim() || !targetAvailable) return
            setBusy(true)
            try {
              if (await onInstruct(run.id, text.trim(), target === '' ? null : Number(target))) setText('')
            } finally {
              setBusy(false)
            }
          },
        },
        h('select', { className: 'dsa-answer-input', 'aria-label': '指令接收任务', value: target, onChange: event => setTarget(event.target.value) },
          h('option', { value: '' }, '该任务的下一次执行或汇总'),
          !targetAvailable ? h('option', { value: target, disabled: true }, '原工作线已停止，请重新选择') : null,
          workers.map(item => h('option', { key: item.index, value: String(item.index) }, item.title ?? `工作线 ${item.index}`))),
        h('input', { className: 'dsa-answer-input', placeholder: '补充这项任务的要求', value: text, onInput: event => setText(event.target.value) }),
        h('button', { type: 'submit', className: 'dsa-linkbtn', disabled: busy || !text.trim() || !targetAvailable }, '发送指令')) : null,
      receipts.map(entry => h('div', { key: entry.id, className: 'dsa-detail-label' },
        `${entry.text} · ${entry.targets
          ? entry.targets.map(item => `工作线 ${item.subtaskIndex} ${receiptLabels[item.status] ?? item.status}`).join('，')
          : receiptLabels[entry.status] ?? entry.status}`)))
    }

    function GoalDecision({ goal, item, onAction, busy }) {
      const [note, setNote] = react.useState('')
      if (item.source?.kind === 'human') {
        const verified = item.source.runtimeVerified === true
        const retry = !verified || item.source.headless
        const action = (answer, label, note) => h('button', {
          type: 'button', className: 'dsa-linkbtn', disabled: busy,
          onClick: () => onAction(goal.id, 'answer', { decisionId: item.id, answer, note }),
        }, label)
        return h('div', { className: 'dsa-attention-card' },
          h('div', { className: 'dsa-detail-q' }, verified ? item.question : '这条旧的登录请求需要重新检查'),
          verified && item.reason ? h('div', { className: 'dsa-detail-label' }, item.reason) : null,
          h('div', { className: 'dsa-goal-actions' },
            action('answer', retry ? '重新检查页面' : '我已完成，继续', retry ? '请重新检查页面' : '已完成，请重新检查页面并继续'),
            action('stop', '停止', '')))
      }
      const labels = { answer: '提交回答', accept: '接受验收', retry: '换做法重试', skip: '跳过此阶段', stop: '停止目标', continue: '继续' }
      const options = Array.isArray(item.options) ? item.options : []
      const actions = options.filter(answer => answer !== 'answer')
      const detail = item.detail || item.reason
      const phaseLabel = item.kind === 'phase-exhausted'
        ? String(item.question).match(/^阶段\s+([^\s「]+)\s+「([^」]+)」/)?.[0]
        : null
      const summary = userFacingText(item.summary || (phaseLabel ? `${phaseLabel}需要你决定下一步。` : item.question), 240) || '需要你决定下一步'
      return h('div', { className: 'dsa-attention-card' },
        h('div', { className: 'dsa-decision-summary' }, summary),
        item.impact ? h('div', { className: 'dsa-decision-impact' }, userFacingText(item.impact, 240)) : null,
        item.source?.options?.length ? h('div', { className: 'dsa-goal-actions' },
          item.source.options.map(option => h('button', {
            key: option, type: 'button', className: 'dsa-chip', disabled: busy,
            onClick: () => onAction(goal.id, 'answer', { decisionId: item.id, answer: 'answer', note: option }),
          }, option))) : null,
        actions.length ? h('div', { className: 'dsa-goal-actions' }, actions.map(answer => h('button', {
          key: answer, type: 'button', className: 'dsa-linkbtn', disabled: busy,
          onClick: () => onAction(goal.id, 'answer', { decisionId: item.id, answer, note: note.trim() }),
        }, labels[answer] ?? '选择此项'))) : null,
        options.includes('answer') ? h('div', { className: 'dsa-answer-row' },
          h('input', { className: 'dsa-answer-input', value: note, 'aria-label': '你的决定', placeholder: '写下你的回答', onInput: event => setNote(event.target.value) }),
          h('button', {
            type: 'button', className: 'dsa-linkbtn', disabled: busy || !note.trim(),
            onClick: () => onAction(goal.id, 'answer', { decisionId: item.id, answer: 'answer', note: note.trim() }),
          }, '提交回答')) : null,
        detail ? h('details', { className: 'dsa-decision-details' },
          h('summary', null, '技术详情'), h('pre', null, userFacingText(detail, 1200))) : null)
    }

    function TaskStatus({ task }) {
      const waiting = Boolean(task.attention?.length)
      const status = waiting ? 'waiting' : task.status
      return h('span', { className: 'dsa-status' },
        StateDot ? h(StateDot, { state: statusDot(waiting, task.status), size: 10 })
          : h('span', { className: 'dsa-rowdot', 'data-status': status }),
        waiting ? '等你决定' : friendlyStatus(status))
    }

    function TaskRow({ task, project, onClick, open, rowRef }) {
      const progress = task.phases?.length
        ? `${task.phases.filter(phase => phase.status === 'completed').length}/${task.phases.length}` : null
      const projectLabel = project && !/^[\x00-\x7f]+$/u.test(project) ? project : ''
      return h('button', {
        type: 'button', className: 'dsa-rowitem dsa-task-row', ref: rowRef, title: cleanRunTitle(task),
        'aria-expanded': open, 'data-current': open, onClick,
      }, h('span', { className: 'dsa-task-label' },
        h('span', null, cleanRunTitle(task)),
        projectLabel ? h('span', { className: 'dsa-hint' }, projectLabel) : null),
      task && progress && !TERMINAL.has(task.status) ? h('span', { className: 'dsa-rowtime', 'aria-label': `${progress} 个阶段已完成` }, progress) : null,
      h(TaskStatus, { task }), h(Icon, { of: open ? 'down' : 'right', size: 14 }))
    }

    function FileCard({ item, onClick }) {
      const name = artifactDisplayName(item, item)
      return h('button', {
        type: 'button', className: 'dsa-file-card', title: name, onClick,
      }, h('span', { className: 'dsa-file-icon' }, FileTypeIcon
        ? h(FileTypeIcon, { path: item.href, size: 18 }) : h(Icon, { of: 'code', size: 16 })),
      h('span', { className: 'dsa-file-name' }, name),
      h(Icon, { of: 'right', size: 14 }))
    }

    function TaskLinks({ run, onReply, onArtifact }) {
      const artifacts = artifactsOf(run)
      const canReply = onReply && (ACTIVE_RUN.has(run.status) || run.status === 'interrupted')
      if (!canReply && artifacts.length === 0) return null
      return h('div', { className: 'dsa-task-links' },
        canReply ? h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => onReply(run) }, '补充要求') : null,
        artifacts.length ? h('div', { className: 'dsa-file-list' }, artifacts.slice(0, 2).map(item =>
          h(FileCard, { key: item.href, item: { ...item, name: artifactDisplayName(item, run) }, onClick: () => onArtifact(run, item) }))) : null)
    }

    function sourceLabel(event) {
      const data = event?.data
      if (!data) return null
      if (event.source === 'github') {
        return [data.repository?.fullName, data.subject?.number ? `#${data.subject.number}` : null,
          data.subject?.title ?? data.subject?.name ?? data.type].filter(Boolean).join(' ')
      }
      return data.subject?.text?.replace(/\s+/gu, ' ').trim().slice(0, 80) || '飞书消息'
    }

    const sourceStatus = {
      registered: '等待投递', dispatching: '正在投递', retrying: '等待重试',
      dispatched: '已进入路由队列', failed: '投递失败', held: '已暂存',
      unauthorized: '投递未获授权', revoked: '绑定已撤销或变更', ignored: '已忽略', unbound: '尚未绑定',
    }

    function GoalCard({ goal, project, projectCwd, model, runs, bindings, onOpen, onToggle, onAction, onReply, onArtifact, onRecord, onBind, onUnbind }) {
      const rowRef = react.useRef(null)
      const [page, setPage] = react.useState(0)
      const [filter, setFilter] = react.useState('all')
      const [recordHint, setRecordHint] = react.useState('')
      const [bindOpen, setBindOpen] = react.useState(false)
      const [sourceChoice, setBindSource] = react.useState('')
      const [bindObject, setBindObject] = react.useState('')
      const [manualSource, setManualSource] = react.useState(false)
      const [bindPhase, setBindPhase] = react.useState('')
      const [bindHint, setBindHint] = react.useState('')
      const sourceState = model.sourceState
      const sourceTypes = ['github', 'feishu'].filter(type => sourceState?.instances?.[type]?.enabled)
      const bindSource = sourceTypes.includes(sourceChoice) ? sourceChoice : sourceTypes[0]
      const instanceId = sourceState?.instances?.[bindSource]?.instanceId
      const recent = sourceState?.recent ?? []
      const available = new Map()
      for (const event of recent) {
        if (event.status === 'unbound' && event.source === bindSource && event.instanceId === instanceId
          && !(model.sourceBindings ?? []).some(item => item.source === event.source
            && item.instanceId === event.instanceId && item.objectId === event.objectId)
          && !available.has(event.objectId)) {
          available.set(event.objectId, sourceLabel(event) || '来源事件')
        }
      }
      const visible = goal.phases.filter(phase => filter === 'all' || (filter === 'completed' ? phase.status === 'completed'
        : filter === 'failed' ? ['failed', 'skipped'].includes(phase.status)
          : !['completed', 'cancelled', 'failed', 'skipped'].includes(phase.status)))
      const pageSize = 30
      const pages = Math.ceil(visible.length / pageSize)
      const currentPage = Math.min(page, Math.max(pages - 1, 0))
      const open = model.selectedGoalId === goal.id
      react.useEffect(() => {
        if (open) rowRef.current?.scrollIntoView?.({ block: 'nearest' })
      }, [open])
      const control = (action, label, body) => h('button', {
        type: 'button', className: 'dsa-linkbtn', disabled: model.goalBusy,
        onClick: () => onAction(goal.id, action, body, goal.ownerSessionId),
      }, label)
      const active = ACTIVE_RUN.has(goal.status) || goal.status === 'needs-decision'
      const canInstruct = active || goal.status === 'paused'
      const phases = new Map(goal.phases.map(phase => [phase.id, phase]))
      const context = open ? (model.contextFacts ?? [])
        .filter(fact => fact.taskId === goal.id && (fact.project ?? null) === projectCwd
          && (!fact.expiresAt || fact.expiresAt > Date.now())) : []
      const aliases = context.filter(fact => fact.kind === 'alias')
      const decisions = [
        ...context.filter(fact => fact.kind === 'decision').map(fact => ({
          id: fact.id, subject: fact.subject, value: fact.value, confirmedAt: fact.confirmedAt,
          phaseId: fact.phaseId, origin: fact.origin, source: fact.source,
        })),
        ...(goal.confirmedDecisions ?? []).map(item => ({
          id: item.id, subject: item.question, value: item.answer, confirmedAt: item.answeredAt,
          phaseId: item.phaseId, origin: 'user', source: 'task-answer',
        })),
      ]
      const evidence = context.filter(fact => fact.kind === 'evidence')
      const sources = context.filter(fact => fact.kind === 'source' || fact.origin === 'external')
      const phaseName = phaseId => phaseId ? phases.get(phaseId)?.title ?? (phaseOrdinal(goal, phaseId) ? `第 ${phaseOrdinal(goal, phaseId)} 步` : '某个阶段') : '整个任务'
      const when = value => {
        const time = new Date(value)
        return Number.isNaN(time.getTime()) ? '' : time.toLocaleDateString()
      }
      const contextLine = (key, label, detail, meta) => h('div', { key, className: 'dsa-detail-label' },
        `${label} · ${detail}`, h('div', null, meta))
      const contextRows = [
        ...aliases.map(fact => contextLine(`alias-${fact.id}`, '别名', fact.value,
          `由你记录 · ${when(fact.confirmedAt)}`)),
        ...decisions.map(fact => contextLine(`decision-${fact.id}`, phaseName(fact.phaseId),
          `${fact.subject} · ${fact.value}`,
          `${fact.source === 'task-answer' ? '来自待办回答' : '由你记录'} · ${when(fact.confirmedAt)}`
          + (fact.expiresAt ? ` · 有效至 ${when(fact.expiresAt)}` : ''))),
        ...sources.map(fact => contextLine(`source-${fact.id}`, '来源',
          `${fact.subject ?? '外部事件'} · ${fact.value ?? ''}`,
          `${fact.source ?? '外部'} · ${when(fact.validFrom ?? fact.confirmedAt)}`)),
        ...evidence.map(fact => contextLine(`evidence-${fact.id}`, '证据', fact.value,
          `${fact.origin === 'run' ? '运行结果' : '记录'} · ${when(fact.observedAt ?? fact.validFrom)}`)),
      ]
      const label = goal.title || goal.goal || '这项任务'
      const phaseReasons = goal.phases.map(phaseReason).filter(Boolean)
      const taskReason = conciseReason(goal.reason ?? goal.stoppedReason?.detail)
      const showTaskReason = taskReason && !phaseReasons.some(reason => reason.includes(taskReason) || taskReason.includes(reason))
      const record = kind => {
        const selected = model.project?.cwd ?? null
        if (selected !== projectCwd) {
          setRecordHint(`请在输入框旁切换到「${project ?? projectCwd ?? '默认工作区'}」，再插入记录命令`)
          return
        }
        setRecordHint('')
        onRecord?.(goal, kind)
      }
      return h('section', { 'aria-label': goal.goal },
        h(TaskRow, { task: goal, project, open, rowRef, onClick: () => onToggle(open ? null : goal.id) }),
        open ? h('div', { className: 'dsa-task-stages' },
          showTaskReason ? h('div', { className: 'dsa-detail-label' }, taskReason) : null,
          goal.impact?.reReview?.length ? h('details', { className: 'dsa-workbench-section' },
            h('summary', null, `变更影响 · ${goal.impact.reReview.length} 项需要重审`),
            goal.impact.reReview.map(item => h('div', { key: item.phaseId, className: 'dsa-detail-label dsa-impact-row' },
              item.runId ? h('button', {
                type: 'button', className: 'dsa-linkbtn', onClick: () => onOpen(item.runId, goal.ownerSessionId),
              }, item.title) : item.title, h('div', null, item.reason))),
            goal.impact.canContinue.length ? h('div', { className: 'dsa-detail-label dsa-impact-row' },
              `仍可使用：${goal.impact.canContinue.map(item => item.title).join('、')}`) : null) : null,
          h('details', { className: 'dsa-workbench-section' },
            h('summary', null, '工作上下文'),
            contextRows.length
              ? contextRows.slice(-14)
              : h('div', { className: 'dsa-detail-label' }, '还没有别名或已确认的决定。'),
            h('div', { className: 'dsa-goal-actions dsa-record-actions' },
              h('button', {
                type: 'button', className: 'dsa-linkbtn', 'aria-label': `给「${label}」加别名`,
                onClick: () => record('alias'),
              }, '加别名'),
              h('button', {
                type: 'button', className: 'dsa-linkbtn', 'aria-label': `记下「${label}」的决定`,
                onClick: () => record('decision'),
              }, '记决定')),
            recordHint ? h('div', { className: 'dsa-hint dsa-record-hint', role: 'status' }, recordHint) : null),
          (onBind && bindSource) || (bindings ?? []).length ? h('details', { className: 'dsa-workbench-section dsa-source-section' },
            h('summary', null, `来源绑定${(bindings ?? []).length ? ` · ${(bindings ?? []).length}` : ''}`),
            (bindings ?? []).map(item => h('div', { key: item.id, className: 'dsa-detail-label dsa-source-row' },
              sourceLabel(recent.find(event => event.source === item.source && event.instanceId === item.instanceId
                && event.objectId === item.objectId)) || `${item.source} · ${item.objectId}`,
              h('div', null, `${phaseName(item.phaseId)} · ${item.autoStart ? '允许自动开工' : '只补上下文'}`),
              (sourceState?.deliveries?.[item.id] ?? []).map(delivery => h('div', { key: delivery.key },
                `${sourceStatus[delivery.status] ?? '收到事件'} · ${delivery.type} · ${new Date(delivery.at).toLocaleString()}`,
                delivery.reason ? h('div', null, delivery.reason) : null,
                delivery.nextAttemptAt ? h('div', null, `下次重试：${new Date(delivery.nextAttemptAt).toLocaleString()}`) : null)),
              onUnbind ? h('button', {
                type: 'button', className: 'dsa-linkbtn', disabled: model.goalBusy,
                'aria-label': `撤销来源绑定 ${item.objectId}`,
                onClick: () => Promise.resolve(onUnbind(item)).catch(error => setBindHint(friendlyError(error).message || '撤销失败')),
              }, '撤销') : null)),
            onBind && bindSource ? h('div', null,
              h('button', {
                type: 'button', className: 'dsa-linkbtn',
                'aria-label': `给「${label}」绑定来源`,
                onClick: () => { setBindOpen(!bindOpen); setBindHint('') },
              }, bindOpen ? '收起绑定' : '绑定来源'),
              bindOpen ? h('div', { className: 'dsa-source-form' },
                h('select', {
                  className: 'dsa-answer-input', 'aria-label': '来源类型', value: bindSource,
                  onChange: event => { setBindSource(event.target.value); setBindObject(''); setBindHint('') },
                }, sourceTypes.map(value => h('option', { key: value, value }, value === 'github' ? 'GitHub' : '飞书'))),
                manualSource ? h('input', {
                  className: 'dsa-answer-input', value: bindObject, 'aria-label': '来源对象 ID',
                  placeholder: '输入来源对象 ID', onChange: event => setBindObject(event.target.value),
                }) : h('select', {
                  className: 'dsa-answer-input', value: bindObject, 'aria-label': '选择收到的来源',
                  onChange: event => setBindObject(event.target.value),
                }, h('option', { value: '' }, available.size ? '选择收到的来源' : '暂无可绑定的事件'),
                [...available].map(([value, name]) => h('option', { key: value, value }, name))),
                h('button', {
                  type: 'button', className: 'dsa-linkbtn',
                  onClick: () => { setManualSource(!manualSource); setBindObject(''); setBindHint('') },
                }, manualSource ? '从已收到的事件选择' : '手动输入 ID'),
                h('select', {
                  className: 'dsa-answer-input', 'aria-label': '归到哪个阶段', value: bindPhase,
                  onChange: event => setBindPhase(event.target.value),
                }, h('option', { value: '' }, '整个任务'),
                goal.phases.filter(phase => !['completed', 'failed', 'skipped', 'cancelled'].includes(phase.status))
                  .map(phase => h('option', { key: phase.id, value: phase.id }, phase.title))),
                h('button', {
                  type: 'button', className: 'dsa-linkbtn', disabled: model.goalBusy,
                  onClick: async () => {
                    const objectId = bindObject.trim()
                    if (!projectCwd) { setBindHint('这个任务还没有工作区，先选一个再绑定'); return }
                    if (!objectId) { setBindHint(manualSource ? '先填写来源对象 ID' : '先选一个来源'); return }
                    setBindHint('正在绑定…')
                    try {
                      await onBind({ source: bindSource, instanceId, objectId, project: projectCwd, taskId: goal.id, phaseId: bindPhase })
                      setBindObject('')
                      setManualSource(false)
                      setBindOpen(false)
                      setBindHint('已绑定，后续来源事件会补充到这个任务')
                    } catch (error) {
                      setBindHint(friendlyError(error).message || '绑定失败')
                    }
                  },
                }, '绑定')) : null) : null,
            bindHint ? h('div', { className: 'dsa-hint dsa-record-hint', role: 'status' }, bindHint) : null) : null,
          goal.batch ? h('div', { className: 'dsa-goal-actions' },
            h('select', { className: 'dsa-answer-input', 'aria-label': '按批量事项状态筛选', value: filter,
              onChange: event => { setFilter(event.target.value); setPage(0) } },
            h('option', { value: 'all' }, '全部事项'), h('option', { value: 'open' }, '待处理'),
            h('option', { value: 'completed' }, '已完成'), h('option', { value: 'failed' }, '失败或跳过')),
            pages > 1 ? h('button', { type: 'button', className: 'dsa-linkbtn', disabled: currentPage === 0, onClick: () => setPage(currentPage - 1) }, '上一页') : null,
            h('span', { className: 'dsa-detail-label' }, pages > 1 ? `${currentPage + 1} / ${pages} 页` : `${visible.length} 项`),
            pages > 1 ? h('button', { type: 'button', className: 'dsa-linkbtn', disabled: currentPage + 1 >= pages, onClick: () => setPage(currentPage + 1) }, '下一页') : null) : null,
          visible.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(phase => {
            const run = runs.get(phase.runId)
            const waitingFor = ['pending', 'ready'].includes(phase.status)
              ? (phase.dependsOn ?? []).map(id => phases.get(id)).filter(item => item && item.status !== 'completed') : []
            const reason = phaseReason(phase) || (waitingFor.length ? '等待前置阶段' : '')
            const reasonDetail = userFacingText(phaseReasonValue(phase), 500)
            const files = run ? artifactsOf(run) : []
            const canRetry = goal.status !== 'needs-decision' && ['failed', 'skipped'].includes(phase.status)
            return h('div', { key: phase.id, className: 'dsa-phase-row' },
              h('div', { className: 'dsa-phase-content' },
                phase.runId ? h('button', {
                  type: 'button', className: 'dsa-phase-title', title: phase.title,
                  onClick: () => onOpen(phase.runId, goal.ownerSessionId),
                }, h('span', null, phase.title), h(Icon, { of: 'right', size: 14 }))
                  : h('div', { className: 'dsa-phase-title' }, h('span', null, phase.title)),
                h('div', { className: 'dsa-phase-meta' }, h(TaskStatus, { task: phase }),
                  reason ? (reasonDetail.length > reason.length
                    ? h('details', { className: 'dsa-phase-reason' },
                      h('summary', null, reason), h('div', null, reasonDetail))
                    : h('span', { className: 'dsa-phase-reason' }, reason)) : null),
                files.length ? h('button', {
                  type: 'button', className: 'dsa-linkbtn dsa-phase-artifact',
                  onClick: () => onArtifact(run, files[0]),
                }, `查看产物${files.length > 1 ? ` · ${files.length}` : ''}`) : null),
              canRetry ? control('retry_phase', '重试', { phaseId: phase.id }) : null)
          }),
          h('div', { className: 'dsa-goal-actions' },
            canInstruct ? h('button', {
              type: 'button', className: 'dsa-linkbtn', onClick: () => onReply(goal),
            }, '补充要求') : null,
            active || goal.status === 'paused' ? h('details', { className: 'dsa-goal-more' },
              h('summary', null, '更多'),
              h('div', { className: 'dsa-goal-more-actions' },
                active && goal.status !== 'needs-decision' ? control('pause', '暂停新阶段') : null,
                goal.status === 'paused' ? control('resume', '继续') : null,
                control('cancel', '停止任务'))) : null),
          goal.instructions?.length ? h('details', { className: 'dsa-workbench-section' },
            h('summary', null, '补充记录'),
            goal.instructions.map(item => {
              const scope = item.phaseId ? (phaseOrdinal(goal, item.phaseId) ? `第 ${phaseOrdinal(goal, item.phaseId)} 步` : '某个阶段') : '整个任务'
              const status = item.targets.some(target => target.status === 'delivered') ? '已写入运行记录'
                : item.targets.length && item.targets.every(target => target.status === 'missed') ? '本轮结束前未送达' : '已登记'
              return h('div', { key: item.id, className: 'dsa-detail-label' }, `${scope} · ${item.text} · ${status}`)
            })) : null) : null)
    }

    function ArtifactPreview({ model, dispatch, onRetry, onReveal, onDownload, onShare, onError, onOpenOriginal, onContinue, onVersion }) {
      const [zoom, setZoom] = react.useState(false)
      const preview = model.preview
      const file = preview.item
      const displayName = artifactDisplayName(file, model.detail)
      const failed = () => onError?.({ message: `这个产物读不出来：${displayName}` })
      let content
      if (preview.kind === 'img') {
        const image = h('img', { className: 'dsa-preview-img', src: preview.url, alt: displayName, onError: failed })
        content = ImageLightbox ? h('button', {
          type: 'button', className: 'dsa-preview-thumb', 'aria-label': `放大预览 ${displayName}`,
          onClick: () => setZoom(true),
        }, image) : image
      } else if (preview.kind === 'html') {
        content = h('iframe', { className: 'dsa-preview-frame', tabIndex: -1, sandbox: '', src: preview.url, title: displayName, onError: failed })
      } else if (preview.kind === 'pdf' || preview.kind === 'binary') {
        content = h('div', { className: 'dsa-preview-text' }, preview.kind === 'pdf'
          ? 'PDF 暂不支持内嵌预览，请下载后查看。' : '此文件暂不支持内嵌预览，请下载后查看。')
      } else if (preview.kind === 'md' && DetailDocument) {
        content = h(DetailDocument, {
          state: model.previewBusy ? { status: 'loading' }
            : model.previewError ? { status: 'error', message: model.previewError }
              : { status: 'found', markdown: model.previewText },
          labels: DETAIL_LABELS, onRetry,
        })
      } else {
        content = h('div', { className: 'dsa-preview-text' },
          model.previewBusy ? '正在读取…' : (model.previewError || model.previewText),
          model.previewError ? h('button', { type: 'button', className: 'dsa-linkbtn', onClick: onRetry }, '重试') : null)
      }
      const shareUrl = model.more?.lastShare && model.more.lastShare.artifactId === artifactIdOf(file)
        ? shareUrlOf(model.more.lastShare) : ''
      return h('div', { className: 'dsa-preview-pane' },
        h('div', { className: 'dsa-preview-tools' },
          h('button', { type: 'button', className: 'dsa-preview-primary', onClick: () => onDownload(file) }, '下载产物'),
          h('details', { className: 'dsa-preview-more' },
            h('summary', null, '更多操作'),
            h('div', { className: 'dsa-preview-menu' },
              file.runId ? h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => onOpenOriginal?.(file) }, '在原任务打开') : null,
              h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => onContinue?.(file) }, '新对话继续'),
              h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => onReveal(file) }, '在文件夹中显示'),
              h(ActionButton, { model, dispatch,
                confirmKey: `share:${artifactIdOf(file)}`, label: '分享', confirmLabel: '确认分享', busy: model.more?.shareBusy === true, ariaLabel: `分享 ${displayName}`,
                detail: `确认为 ${displayName} 创建只读分享？`, onConfirm: () => onShare?.(file),
              })))),
        shareUrl ? h('div', { className: 'dsa-hint dsa-composer-hint', role: 'status' },
          `分享链接已创建：${shareUrl}`) : null,
        listOf(file.versions).length > 1 ? h('div', { className: 'dsa-preview-versions', 'aria-label': '产物版本' },
          h('div', { className: 'dsa-hint' }, `共 ${file.versionCount ?? listOf(file.versions).length} 个版本`),
          listOf(file.versions).map((version, index) => h('button', { key: version.id ?? index, type: 'button', className: 'dsa-linkbtn',
            onClick: () => onVersion ? onVersion({ ...file, ...version }) : onOpenOriginal?.(version) }, `${formatTime(version.at)} · ${version.goal ? userFacingText(version.goal, 48) : '任务版本'}`))) : null,
        h('div', { className: 'dsa-preview-content' }, content),
        zoom && ImageLightbox ? h(ImageLightbox, {
          src: preview.url, alt: displayName, labels: { dialog: '图片预览', close: '关闭图片预览' },
          onClose: () => setZoom(false),
        }) : null)
    }

    function detailLineText(value) {
      return String(value ?? '')
        .replace(/[`*_>]/g, '')
        .replace(/^#{1,6}\s+/gm, '')
        .split(/\r?\n/)
        .map(line => line.replace(/[ \t]+/g, ' ').trim())
        .filter(Boolean)
        .join('\n')
    }

    function renderInlineMarkdown(value) {
      const source = String(value ?? '')
      const pattern = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g
      const nodes = []
      let cursor = 0
      let match
      while ((match = pattern.exec(source))) {
        if (match.index > cursor) nodes.push(source.slice(cursor, match.index))
        nodes.push(h('a', {
          key: `link-${match.index}`, className: 'dsa-inline-link', href: match[2],
          target: '_blank', rel: 'noreferrer noopener', onClick: event => event.stopPropagation(),
        }, match[1]))
        cursor = pattern.lastIndex
      }
      if (!nodes.length) return source
      if (cursor < source.length) nodes.push(source.slice(cursor))
      return nodes
    }

    function plainDetailText(value) {
      return detailLineText(value)
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/https?:\/\/[^\s)]+/g, '')
    }

    function conciseReason(value) {
      const raw = plainDetailText(value).replace(/\s+/g, ' ').trim()
      if (!raw) return ''
      if (/missing capability|blocked by a missing capability/i.test(raw)) return '缺少所需能力'
      if (/token budget exceeded/i.test(raw)) return 'Token 预算已用尽'
      let text = raw.replace(/^not started because\s+/i, '')
        .split(/[。；;]/)[0]
        .replace(/\b[wp]\d+\b/gi, '')
        .replace(/^phase\s+\d+\s*[:\-]?\s*/i, '')
        .replace(/^phase objective\s*:\s*/i, '')
        .replace(/\s*\([^)]*tokens?\)\s*/ig, '')
        .replace(/\s+/g, ' ')
        .trim()
      if (text.length > 72) text = `${text.slice(0, 72).trim()}…`
      return text
    }

    function phaseReasonValue(phase) {
      return phase?.outcome ?? phase?.reason ?? phase?.skipReason ?? phase?.error
        ?? phase?.lastOutcome?.error ?? phase?.lastOutcome?.skipReason
    }

    function phaseReason(phase) {
      return conciseReason(phaseReasonValue(phase))
    }

    function userFacingText(value, limit = 180) {
      const text = plainDetailText(value)
        .replace(/\(\s*\d+\s*\/\s*\d+\s*tokens?\s*\)/gi, '')
        .replace(/\b\d+\s*\/\s*\d+\s*tokens?\b/gi, '')
        .replace(/\b\d+\s*tokens?\b/gi, '')
        .replace(/\b[wp]\d+\b/gi, '')
        .replace(/not started because/gi, '未开始，原因：')
        .replace(/blocked by a missing capability/gi, '缺少所需能力')
        .replace(/token budget exceeded/gi, 'Token 预算已用尽')
        .replace(/\bphase objective\s*:\s*/gi, '阶段目标：')
        .replace(/\b(?:run|goal|task|phase|worker|subtask|decision|approval)[-_][a-z0-9][a-z0-9_-]*\b/gi, '')
        .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '')
        .replace(/(阶段|工作线|任务)\s+(?=[\u4e00-\u9fff「])/gu, '$1')
        .replace(/\s+/g, ' ')
        .trim()
      return text.length > limit ? `${text.slice(0, limit).trim()}…` : text
    }

    function summarizeRunTitle(value) {
      let text = plainDetailText(value)
        .replace(/^这是(?:一个|一项|一份)?\s*/u, '')
        .replace(/^this is (?:a|an|the)?\s*/i, '')
        .replace(/https?:\/\/[^\s，。；]+/gi, '')
        .replace(/[a-z]:\\[^\s，。；]+/gi, '')
        .split(/(?:[。！？!?；;\n]|\s+\d+[.)、]\s*|\s+(?=请(?:只|不要|在)|完成后|操作步骤))/u)[0]
        .replace(/[「」\"'“”]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
      if (!text) return '任务'
      return text.length > 32 ? `${text.slice(0, 32).trim()}…` : text
    }

    function cleanRunTitle(run) {
      const raw = run.phaseTitle || run.title || run.goal || '任务结果'
      const source = String(raw).trim()
      if ([run.id, run.goalId, run.taskId, run.runId].includes(source)
        || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(source)) return '任务结果'
      const title = String(raw)
        .replace(/^This run is phase\s+\d+\s+of\s+\d+\s*:\s*/i, '')
        .replace(/\s+Phase\s+(?:objective|acceptance|context|goal)\b.*$/i, '')
        .replace(/^阶段\s*\d+\s*[:：]\s*/u, '')
      return summarizeRunTitle(title) || '任务结果'
    }

    function runPhaseLabel(run) {
      const phases = Array.isArray(run.phases) ? run.phases : []
      const index = Number.isInteger(run.phaseIndex) ? run.phaseIndex
        : phases.findIndex(phase => phase.id === run.phaseId)
      return index >= 0 && phases.length ? `第 ${index + 1}/${phases.length} 阶段` : null
    }

    function phaseOrdinal(task, phaseId) {
      const index = (task?.phases ?? []).findIndex(phase => phase.id === phaseId)
      return index >= 0 ? index + 1 : null
    }

    function isTechnicalRunText(value) {
      return /this run is phase|\bobjective\b|phase acceptance|work on this phase|acceptance conditions/i.test(String(value ?? ''))
    }

    function isActionLine(value) {
      return /需要处理|待处理|下一步|优先处理|TODO|待办|需要你|action items|requires? (?:your|attention)/i.test(String(value ?? ''))
    }

    function terminalRunSummary(status) {
      if (status === 'completed' || status === 'succeeded') return '任务已完成。'
      if (status === 'partial') return '任务部分完成。'
      if (status === 'failed') return '任务未完成，请查看技术详情。'
      if (['stopped', 'cancelled', 'canceled', 'budget-stopped'].includes(status)) return '任务已停止。'
      return '任务已结束。'
    }

    function runSummary(run) {
      const title = userFacingText(cleanRunTitle(run))
      const direct = run.summary ?? run.phaseSummary ?? run.resultSummary ?? run.acceptance?.summary
      const directText = direct ? userFacingText(direct) : ''
      if (directText.length >= 16 && directText !== title && !isTechnicalRunText(directText) && !isActionLine(directText)) return directText
      const text = detailLineText(run.output || run.report || '')
      if (!text) return TERMINAL.has(run.status) ? terminalRunSummary(run.status) : ''
      const lines = text.split(/\n+/).map(line => userFacingText(line)).filter(Boolean)
      const candidate = lines.find(line => line.length >= 20
        && !isTechnicalRunText(line)
        && !isActionLine(line)
        && !/^https?:/i.test(line)
        && line !== title
        && !title.startsWith(line))
      if (candidate) return candidate
      return TERMINAL.has(run.status) ? terminalRunSummary(run.status) : ''
    }

    function runActionItems(run, summary = '') {
      const lines = detailLineText(run.output || run.report || '').split(/\n+/).map(line => userFacingText(line)).filter(Boolean)
      const items = lines.filter(isActionLine)
        .filter(line => !/^需要处理(?:的)?事项$/u.test(line))
        .map(line => line.replace(/^[-*]\s*/u, '').replace(/^优先处理\s*/u, '优先处理：'))
        .filter((line, index, all) => line && all.indexOf(line) === index)
        .filter(line => {
          const canonical = value => plainDetailText(value).replace(/[：:\s]/g, '')
          return canonical(line) && !canonical(summary).includes(canonical(line))
        })
        .slice(0, 2)
      if (!items.length && ['failed', 'interrupted', 'partial'].includes(run.status)) {
        const failed = (run.acceptance?.checks ?? []).find(check => check.ok === false)
        if (failed) items.push(`需要处理：${userFacingText(failed.text)}`)
      }
      return items
    }

    function artifactDisplayName(item, run) {
      const rawName = String(item.name ?? String(item.href ?? item.path ?? '').split(/[\\/]/).pop() ?? '')
      const name = rawName.replace(/^.*?Phase objective\s*:\s*/i, '').replace(/\s+/g, ' ').trim()
      const promptLike = /Phase objective/i.test(rawName) || name.length > 48 || /[。！？!?]|请|不要|实际调用|操作：/u.test(name)
      if (name && !/^\d{8}T\d{6}/u.test(name) && !promptLike) return name
      const ext = String(item.href ?? name).split('.').pop()?.toLowerCase()
      const base = cleanRunTitle(run)
      if (ext === 'md' || ext === 'markdown') {
        return base.length > 52 ? `${base.slice(0, 52)}…报告` : `${base}报告`
      }
      if (ext === 'pdf') return 'PDF 报告'
      if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return '图片'
      return `${base}交付物`
    }

    function RunDetail(props) {
      const { model } = props
      const run = model.detail
      if (!run) return null
      if (model.workerSession) return model.workerSession.transcript.messages.length
        ? h(Transcript, { model: model.workerSession.transcript })
        : h('div', { className: 'dsa-workbench-empty' }, '暂无会话记录')
      if (model.preview) return h(ArtifactPreview, {
        key: model.preview.url, model, dispatch: props.dispatch, onRetry: props.onRetryPreview, onReveal: props.onReveal, onDownload: props.onDownload,
        onShare: props.onShare, onError: props.onPreviewError,
        onOpenOriginal: props.onOpenOriginal, onContinue: props.onContinue, onVersion: props.onArtifact,
      })
      const linkedEntries = (model.workbench?.inbox ?? []).filter(entry => entry.kind === 'decision'
        && entry.item?.source?.runId === run.id)
      const linkedIds = new Set(linkedEntries.map(entry => entry.item.source?.attentionId))
      const linkedDecisionIds = new Set(linkedEntries.map(entry => entry.item.id))
      const attention = (run.attention ?? []).filter(item => !linkedIds.has(item.id) && !linkedDecisionIds.has(item.id))
      const artifacts = artifactsOf(run).map(item => ({ ...item, name: artifactDisplayName(item, run) }))
      const workers = (run.subtasks ?? []).filter(task => task.childId)
      const running = ACTIVE_RUN.has(run.status)
      const planPreview = model.more?.planRunId === run.id ? model.more.planPreview : null
      const phaseLabel = runPhaseLabel(run)
      const summary = runSummary(run)
      const actionItems = runActionItems(run, summary)
      const report = run.output || run.report
      const meta = [
        run.subtasks?.length ? `${run.subtasks.length} 条工作线` : null,
        run.phases?.length > 1 ? `${run.phases.length} 个阶段` : null,
      ].filter(Boolean)
      return h('div', { className: 'dsa-workbench-scroll dsa-run-detail', 'aria-label': '任务详情' },
        h('header', { className: 'dsa-run-detail-head' },
          h('div', { className: 'dsa-run-detail-title' },
            h('div', { className: 'dsa-run-detail-meta' }, h(TaskStatus, { task: run }),
              phaseLabel ? h('span', null, phaseLabel) : null))),
        running || run.status === 'interrupted' ? h('div', { className: 'dsa-run-primary-actions' },
          h('button', { type: 'button', className: 'dsa-chip', onClick: () => props.onReply(run) }, '补充要求'),
          running ? h('details', { className: 'dsa-goal-more' },
            h('summary', null, '更多'),
            h('div', { className: 'dsa-goal-more-actions' },
              h('button', {
                type: 'button', className: 'dsa-linkbtn dsa-stop-task',
                disabled: model.detailBusy, onClick: () => props.onCancelRun(run.id),
              }, '停止任务'))) : null) : null,
        attention.map(item => h(QuestionCard, {
          key: item.id, item,
          onAnswer: answer => props.onAnswer(run.id, item.id, answer),
        })),
        linkedEntries.map(entry => h(GoalDecision, {
          key: entry.id, goal: { id: entry.goalId }, item: entry.item, busy: model.goalBusy,
          onAction: props.onGoalAction,
        })),
        summary ? h('section', { className: 'dsa-run-section dsa-run-summary' },
          h('h3', null, '结论'), h('p', null, renderInlineMarkdown(summary))) : null,
        actionItems.length ? h('section', { className: 'dsa-run-section' },
          h('h3', null, '下一步'),
          h('ul', { className: 'dsa-run-action-list' }, actionItems.map((item, index) => h('li', { key: `${index}:${item}` }, renderInlineMarkdown(item))))) : null,
        run.phases?.length > 1 ? h('section', { className: 'dsa-run-section' },
          h('h3', null, '阶段'),
          h('ul', { className: 'dsa-run-action-list' }, run.phases.map((phase, index) => h('li', { key: phase.id ?? index },
            `${phase.title || `第 ${index + 1} 步`} · ${friendlyStatus(phase.status)}`)))) : null,
        artifacts.length ? h('section', { className: 'dsa-run-section' },
          h('h3', null, '交付物'), h('div', { className: 'dsa-file-list' }, artifacts.map(item =>
            h(FileCard, { key: item.href, item, onClick: () => props.onArtifact(item) })))) : null,
        planPreview ? h(PlanPreviewView, {
          model, run, preview: planPreview, busy: model.more?.planBusy === true, showButton: false,
          onPreview: () => props.onPreviewPlan(run), onClose: props.onClosePlan,
        }) : null,
        h('details', { className: 'dsa-run-technical' },
          h('summary', null, '技术详情'),
          h('div', { className: 'dsa-run-technical-body' },
            meta.length ? h('div', { className: 'dsa-run-technical-meta' }, meta.map(item => h('span', { key: item }, item))) : null,
            h('div', { className: 'dsa-run-technical-actions' },
              planPreview ? null : h('button', { type: 'button', className: 'dsa-linkbtn', disabled: model.more?.planBusy === true, onClick: () => props.onPreviewPlan(run) }, '查看任务拆解'),
              props.onEvidence ? h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => props.onEvidence(run.id) }, '查看验收结果') : null),
            run.goal ? h('section', null, h('h4', null, '原始目标'), h('pre', { className: 'dsa-run-raw' }, run.goal)) : null,
            report ? h('section', null, h('h4', null, '完整报告'),
              h('div', { className: 'dsa-run-report' }, h(MarkdownContent, { text: report }))) : null,
            run.acceptance?.checks?.length ? h('section', null, h('h4', null, '验收记录'),
              run.acceptance.checks.map(check => {
                const status = check.source === 'model'
                  ? (check.ok === true ? '模型判断通过' : check.ok === false ? '模型判断未通过' : '未经判断')
                  : check.unverified || check.integrity === false ? '无法核验' : check.ok ? '机器校验通过' : '机器校验未通过'
                const evidence = check.exitCode != null ? `退出码 ${check.exitCode}` : check.detail
                return h('div', { key: check.id, className: 'dsa-detail-label', title: check.receipt },
                  `${check.text} · ${status}${evidence ? ` · ${evidence}` : ''}`)
              })) : null,
            workers.length ? h('section', null, h('h4', null, '工作线'),
              workers.map(task => h('button', {
                key: task.childId, type: 'button', className: 'dsa-rowitem',
                onClick: () => props.onOpenWorker(run.id, task.childId),
              }, h('span', { className: 'dsa-rowtitle' }, task.title),
              h(TaskStatus, { task }), h(Icon, { of: 'right', size: 14 })))) : null,
            running || run.status === 'interrupted' || run.instructions?.length || run.followups?.length
              ? h('section', null, h('h4', null, '补充指令与回执'),
                h(InstructionForm, { key: run.id, run, onInstruct: props.onInstruct })) : null)))
    }

    function QuestionCard({ item, onAnswer }) {
      const [draft, setDraft] = react.useState('')
      const [busy, setBusy] = react.useState(false)
      const answer = async value => {
        if (!value.trim() || busy) return
        setBusy(true)
        try {
          if (await onAnswer(value.trim())) setDraft('')
        } finally {
          setBusy(false)
        }
      }
      if (item.kind === 'human') {
        const retry = !item.handoff || item.handoff.headless
        return h('div', { className: 'dsa-attention-card' },
          h('div', { className: 'dsa-attention-title' }, item.handoff ? '需要本人操作' : '需要重新检查'),
          h('div', null, item.handoff ? item.question : '这条旧的登录请求需要重新检查'),
          item.handoff && item.url ? h('div', { className: 'dsa-attention-desc' }, item.url) : null,
          item.handoff && item.reason ? h('div', { className: 'dsa-attention-desc' }, item.reason) : null,
          h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy,
            onClick: () => answer(retry ? '请重新检查页面' : '已完成，请重新检查页面并继续'),
          }, retry ? '重新检查页面' : '我已完成，继续'))
      }
      return h('div', { className: 'dsa-attention-card' },
        h('div', { className: 'dsa-attention-title' }, item.source === 'plan' ? '计划确认' : '等你决定'),
        h('div', null, userFacingText(item.question, 300)),
        item.reason ? h('div', { className: 'dsa-attention-desc' }, userFacingText(item.reason, 300)) : null,
        (item.options ?? []).length ? h('div', { className: 'dsa-goal-actions' }, item.options.map(option => h(Button ?? 'button', {
          key: option, type: 'button', variant: Button ? 'outline' : undefined, size: Button ? 'sm' : undefined,
          className: Button ? undefined : 'dsa-chip', disabled: busy, onClick: () => answer(option),
        }, option))) : null,
        h('form', {
          className: 'dsa-answer-row',
          onSubmit: event => {
            event.preventDefault()
            answer(draft)
          },
        },
        h(Input ?? 'input', {
          className: 'dsa-answer-input', value: draft, 'aria-label': '回答', placeholder: '写下回答',
          onChange: event => setDraft(event.target.value),
        }),
        h(Button ?? 'button', {
          type: 'submit', variant: Button ? 'primary' : undefined, size: Button ? 'sm' : undefined,
          className: Button ? undefined : 'dsa-chip', disabled: busy || !draft.trim(),
        }, '提交')))
    }

    function Inbox({ model, dispatch }) {
      const entries = model.workbench?.inbox ?? []
      const unread = entries.filter(entry => !entry.read).length
      const groups = new Map()
      for (const entry of entries) {
        const key = entry.project?.cwd ?? null
        if (!groups.has(key)) groups.set(key, { title: entry.project?.name ?? '超级智能体', entries: [] })
        groups.get(key).entries.push(entry)
      }
      return h('div', { className: 'dsa-workbench-scroll' },
        unread ? h('div', { className: 'dsa-inbox-actions' },
          h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => dispatch({ type: 'readInbox' }) }, '全部标为已读')) : null,
        entries.length === 0 ? h('div', { className: 'dsa-workbench-empty', role: 'status' },
          model.workbenchError ? h('div', null,
            h('div', null, `待办读取失败：${model.workbenchError}`),
            h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => dispatch({ type: 'refreshWorkbench' }) }, '重试'))
            : model.workbench ? '暂无待处理事项' : '正在读取待办…') : null,
        [...groups].map(([key, group]) => h('section', { key: key ?? 'global' },
          h('h3', { className: 'dsa-inbox-project', title: key ?? undefined }, group.title),
          group.entries.map(entry => h('div', { key: entry.id, className: 'dsa-workbench-section' },
            h('div', { className: 'dsa-inbox-meta' },
              !entry.read ? h('span', { className: 'dsa-inbox-unread', role: 'img', 'aria-label': '未读' }) : null,
              entry.kind === 'approval' ? entry.item.source || '工具审批' : entry.title),
            entry.kind === 'approval' ? h(Approvals, {
              approvals: [entry.item], busy: model.approvalBusy, sessionId: model.sessionId,
              onDecide: (id, decision) => dispatch({ type: 'decide', id, decision }),
            }) : entry.kind === 'decision' ? h(GoalDecision, {
              goal: { id: entry.goalId }, item: entry.item, busy: model.goalBusy,
              onAction: (goalId, action, body) => dispatch({ type: 'goalAction', goalId, action, body, owner: entry.sessionId }),
            }) : h(QuestionCard, {
              item: entry.item, onAnswer: answer => dispatch({ type: 'answer', runId: entry.runId,
                attentionId: entry.item.id, answer, owner: entry.sessionId }),
            }))))))
    }

    function Seat({ model, dispatch }) {
      const [railOpen, setRailOpen] = react.useState(model.inboxOpen === true)
      const [railPreference, setRailPreference] = react.useState(null)
      const [view, setView] = react.useState(model.inboxOpen ? 'more' : 'tasks')
      const [workspaceOpen, setWorkspaceOpen] = react.useState(false)
      const rootRef = react.useRef(null)
      const workspaceRef = react.useRef(null)
      const composerApi = react.useRef(null)
      const autoOpenRef = react.useRef(null)
      const activeView = view
      const closeMenus = () => {
        setWorkspaceOpen(false)
      }
      const selectView = (next, toggle = false) => {
        closeMenus()
        if (toggle && railOpen && activeView === next) {
          setRailPreference(false)
          setRailOpen(false)
          return
        }
        setRailPreference('open')
        setRailOpen(true)
        setView(next)
        if (activeView !== next && (model.workerSession || model.preview || model.detail)) dispatch({ type: 'closeRun' })
        if (model.inboxOpen) {
          dispatch({ type: 'showInbox', open: false })
          if (next === 'more') dispatch({ type: 'closeMore' })
        }
      }
      const openInbox = () => {
        closeMenus()
        setRailPreference('open')
        setRailOpen(true)
        setView('more')
        if (model.workerSession || model.preview || model.detail) dispatch({ type: 'closeRun' })
        return dispatch({ type: 'showInbox', open: true })
      }
      const openPanel = panel => {
        selectView('more')
        dispatch({ type: 'openMore', panel })
      }
      const inspectRun = (runId, owner) => {
        setRailPreference('open')
        setRailOpen(true)
        return dispatch({ type: 'openRun', runId, owner })
      }
      const openWorkerSession = (runId, childId) => {
        selectView('tasks')
        setRailPreference('open')
        setRailOpen(true)
        return dispatch({ type: 'openWorker', runId, childId })
      }
      const showGoal = goalId => {
        selectView('tasks')
        dispatch(goalId ? { type: 'openTask', taskId: goalId } : { type: 'focusGoal', goalId: null })
      }
      const replyRun = async (run, phase) => {
        setRailPreference(false)
        setRailOpen(false)
        await dispatch({ type: 'replyRun', run, phase })
        setTimeout(() => composerApi.current?.focus?.(), 0)
      }
      // Record commands only prefill the composer; sending stays the user's
      // own click, so the text goes through the plain message entry.
      const recordFact = (task, kind) => {
        const api = composerApi.current
        if (!api) return false
        api.insert(kind === 'alias' ? `/别名 ${task.id} | ` : `/决定 ${task.id} | `)
        // Close the drawer either way: a kept draft asks for an explanation,
        // and that hint sits in the composer on wide and narrow layouts alike.
        setRailPreference(false)
        setRailOpen(false)
        return true
      }
      const workspaceAction = async action => {
        const changed = await dispatch(action)
        if (changed) {
          setWorkspaceOpen(false)
          const focus = () => workspaceRef.current?.querySelector('.dsa-project-chip, .dsa-add')?.focus?.()
          if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focus)
          else focus()
        }
        return changed
      }
      react.useEffect(() => {
        if (!workspaceOpen || typeof document === 'undefined') return undefined
        const outside = event => {
          if (!workspaceRef.current?.contains(event.target)) closeMenus()
        }
        document.addEventListener('pointerdown', outside)
        return () => document.removeEventListener('pointerdown', outside)
      }, [workspaceOpen])
      const onKeyDown = event => {
        if (event.defaultPrevented) return
        if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'b') {
          event.preventDefault()
          setRailPreference(railOpen ? false : 'open')
          setRailOpen(open => !open)
        } else if (event.key === 'Escape') {
          if (workspaceOpen) {
            closeMenus()
            const focus = () => workspaceRef.current?.querySelector('.dsa-project-chip, .dsa-add')?.focus?.()
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focus)
            else focus()
          } else if (railOpen && activeView === 'more' && model.more?.panel) dispatch({ type: 'closeMore' })
          else if (railOpen && model.workerSession) dispatch({ type: 'closeWorker' })
          else if (railOpen && model.preview) dispatch({ type: 'closePreview' })
          else if (railOpen && model.detail) dispatch({ type: 'closeRun' })
          else {
            setRailPreference(false)
            setRailOpen(false)
          }
        }
      }
      if (model.phase === 'loading') {
        return h('div', { className: 'dsa-root' },
          h('div', { className: 'dsa-empty' },
            h('div', { className: 'dsa-note', role: 'status' }, '正在连接超级智能体…')))
      }
      if (model.phase === 'error') {
        return h('div', { className: 'dsa-root' },
          h('div', { className: 'dsa-empty' },
            h('div', { className: 'dsa-note' }, model.reason || '暂时连不上超级智能体'),
            h('div', { className: 'dsa-hint' }, model.hint || '请确认 DSH 已启动，然后重试。'),
            h(Button ?? 'button', {
              variant: Button ? 'outline' : undefined, type: 'button', onClick: () => dispatch({ type: 'retry' }),
            }, '重试'),
            model.technicalReason ? h('details', { className: 'dsa-error-details' },
              h('summary', null, '技术详情'), h('pre', null, model.technicalReason)) : null))
      }
      const empty = !model.messages.length && !model.typing
      const chatUnavailable = model.capabilities?.chat === false
      const closePreview = () => dispatch({ type: 'closePreview' })
      const closeWorker = () => dispatch({ type: 'closeWorker' })
      const closeRail = () => {
        setRailPreference(false)
        setRailOpen(false)
      }
      return h('div', { className: 'dsa-root', onKeyDown, ref: rootRef },
        h(Header, {
          railOpen,
          onToggle: () => railOpen ? closeRail() : selectView(activeView),
        }),
        model.toast
          ? (Toast ? h(Toast, {
            key: model.toast.text, text: model.toast.text,
            tone: model.toast.kind === 'ok' ? 'success' : undefined, holdMs: model.toast.kind === 'err' ? 6000 : 3000,
            onDone: () => dispatch({ type: 'dismissToast' }),
          }) : h(Notice, { toast: model.toast })) : null,
        h('div', { className: 'dsa-body', 'data-rail': railOpen ? 'open' : 'closed' },
          h('main', { className: 'dsa-main', 'data-empty': empty },
            h(Transcript, {
              model, scrollRef: model.scrollRef, onReply: message => dispatch({ type: 'reply', message }), onTask: showGoal,
              onReceipt: message => {
                selectView('tasks')
                dispatch({ type: 'openReceipt', message })
              },
              onChoose: (requestId, target) => dispatch({ type: 'chooseTask', requestId, target }),
              onWorker: openWorkerSession,
            }),
            h('div', { className: 'dsa-compose-area' },
              empty ? h('h1', { className: 'dsa-empty-title' }, PANEL_LABEL)
                : h('h1', { className: 'dsa-sr-only' }, PANEL_LABEL),
              h(WorkspaceSuggestionCard, {
                suggestion: model.workspaceSuggestion,
                onUse: project => workspaceAction({ type: 'selectProject', project }),
                onChange: () => setWorkspaceOpen(open => !open),
              }),
              chatUnavailable ? h('div', { className: 'dsa-chat-unavailable', role: 'status' },
                model.capabilities.reason || '暂时无法对话') : null,
              h(Composer, {
                model, disabled: chatUnavailable, apiRef: composerApi,
                workspaceRef, workspaceOpen, onWorkspace: () => setWorkspaceOpen(open => !open),
                workspace: workspaceOpen ? h(WorkspacePicker, {
                  workbench: model.workbench, project: model.project, anchorRef: workspaceRef,
                  onSelect: project => workspaceAction({ type: 'selectProject', project }),
                  onAdd: cwd => workspaceAction({ type: 'registerProject', cwd }),
                  onPick: () => workspaceAction({ type: 'pickProject' }),
                }) : null,
                insert: model.uploadInsert, uploading: model.uploading === true,
                onInserted: () => dispatch({ type: 'inserted' }),
                onUpload: (file, project) => dispatch({ type: 'upload', file, project }),
                onSend: text => dispatch({ type: 'send', text }),
                onStopSending: () => dispatch({ type: 'stopSending' }),
                onClearReply: () => dispatch({ type: 'reply' }),
              }))),
          railOpen ? h('button', {
            type: 'button', className: 'dsa-rail-scrim', tabIndex: -1,
            'aria-label': '关闭侧栏', onClick: closeRail,
          }) : null,
          railOpen ? h(Rail, {
            model, view: activeView, onView: selectView, onClose: closeRail, autoOpenRef,
            onOpen: inspectRun, onGoal: showGoal, onReply: replyRun, onRecord: recordFact,
            onBind: (goalId, payload) => dispatch({ type: 'sourceBind', ...payload }),
            onUnbind: item => dispatch({ type: 'sourceUnbind', id: item.id }),
            onCloseRun: () => dispatch({ type: 'closeRun' }),
            onRetryRun: () => dispatch({ type: 'retryRun' }),
            onClosePreview: closePreview, onCloseWorker: closeWorker,
            onGoalAction: (goalId, action, body, owner) => dispatch({ type: 'goalAction', goalId, action, body, owner }),
            onArtifact: (run, item) => dispatch({ type: 'openWorkbenchArtifact', run, item }),
            more: h(MoreHub, { model, dispatch,
              inbox: h(Inbox, { model, dispatch }),
              artifacts: h(ArtifactLibrary, {
                model, onLoad: filters => dispatch({ type: 'loadArtifacts', filters }),
                onArtifact: item => dispatch({ type: 'openWorkbenchArtifact', run: item, item }),
              }),
            }),
            detail: h(RunDetail, {
              model, dispatch, onReply: replyRun, onInbox: () => openInbox(),
              onGoalAction: (goalId, action, body, owner) => dispatch({ type: 'goalAction', goalId, action, body, owner }),
              onOpenWorker: openWorkerSession,
              onCancelRun: runId => dispatch({ type: 'cancelRun', runId }),
              onInstruct: (runId, text, subtaskIndex) => dispatch({
                type: 'instructRun', runId, text, subtaskIndex, owner: model.detail?.parentSessionId,
              }),
              onAnswer: (runId, attentionId, answer) => dispatch({ type: 'answer', runId, attentionId, answer }),
              onArtifact: item => dispatch({ type: 'artifact', item }),
              onRetryPreview: () => dispatch({ type: 'retryPreview' }),
              onPreviewError: message => dispatch({ type: 'previewError', message }),
              onReveal: item => dispatch({ type: 'revealArtifact', item }),
              onDownload: item => dispatch({ type: 'downloadArtifact', item }),
              onShare: item => dispatch({ type: 'shareArtifact', item }),
              onOpenOriginal: item => dispatch({ type: 'openOriginalArtifact', item }),
              onContinue: async item => {
                setRailPreference(false)
                setRailOpen(false)
                const continued = await dispatch({ type: 'continueArtifact', item })
                setTimeout(() => composerApi.current?.focus?.(), 0)
                return continued
              },
              onPreviewPlan: run => dispatch({ type: 'previewPlan', runId: run.id }),
              onClosePlan: () => dispatch({ type: 'clearPlanPreview' }),
              onEvidence: runId => {
                selectView('more')
                return dispatch({ type: 'openMore', panel: 'evidence', runId })
              },
            }),
          }) : null))
    }

    /** One-line status above the composer; errors stay until replaced. */
    function Notice(props) {
      if (!props.toast) return null
      return h('div', { className: 'dsa-toast', role: 'status', 'aria-live': 'polite', 'aria-atomic': true, 'data-kind': props.toast.kind }, props.toast.text)
    }

    function Panel() {
      const [model, setModel] = react.useState(initialModel)
      const [attempt, setAttempt] = react.useState(0)
      const scrollRef = react.useRef(null)
      const modelRef = react.useRef(model)
      const workbenchRequest = react.useRef(0)
      const detailRequest = react.useRef(0)
      const workerRequest = react.useRef(0)
      const workerTarget = react.useRef(null)
      const previewRequest = react.useRef(0)
      const sessionRequest = react.useRef({ sessionId: model.sessionId, generation: 0 })
      if (sessionRequest.current.sessionId !== model.sessionId) {
        sessionRequest.current = { sessionId: model.sessionId, generation: sessionRequest.current.generation + 1 }
        detailRequest.current += 1
        workerRequest.current += 1
        workerTarget.current = null
        previewRequest.current += 1
      }
      const artifactRequest = react.useRef(0)
      const automationRequest = react.useRef(0)
      const moreRequest = react.useRef(0)
      const memoryRequest = react.useRef(0)
      const automationRunKeys = react.useRef(new Map())
      const sendRequest = react.useRef(null)
      const sendAbort = react.useRef(null)
      modelRef.current = model

      const patch = updater => setModel(current => {
        const base = current.more ? current : { ...current, more: initialMore() }
        return updater(base)
      })

      async function mutateMore(key, operation, refreshPanel = null) {
        patch(current => ({ ...current, more: { ...current.more, busy: { ...current.more.busy, [key]: true }, error: '' } }))
        try {
          const result = await operation()
          if (refreshPanel) await actions.loadMore({ panel: refreshPanel, force: true, silent: true }).catch(() => {})
          return result
        } catch (error) {
          if (error.status === 409 && key.startsWith('capability:')) {
            await actions.loadMore({ panel: 'capabilities', force: true }).catch(() => {})
          } else if (error.status === 409 && key.startsWith('automation:')) {
            await actions.loadMore({ panel: 'automations', force: true, silent: true }).catch(() => {})
            const id = key.split(':')[1]
            if (id) patch(current => ({ ...current, more: { ...current.more,
              automations: listOf(current.more.automations, 'rules', 'items').map(rule => rule.id === id
                ? { ...rule, name: rule.name?.endsWith('（已刷新）') ? rule.name : `${rule.name}（已刷新）` }
                : rule) } }))
          }
          patch(current => ({ ...current, more: { ...current.more, error: friendlyError(error).message } }))
          throw error
        } finally {
          patch(current => ({ ...current, more: { ...current.more, busy: omitKey(current.more.busy, key),
            confirming: { ...current.more.confirming, [key]: false } } }))
        }
      }

      async function refreshWorkbench() {
        const request = ++workbenchRequest.current
        const sessionId = modelRef.current.sessionId
        patch(current => current.sessionId === sessionId ? { ...current, workbenchError: '' } : current)
        try {
          // Sources are optional; an install without them simply shows no
          // binding section instead of failing the whole workbench refresh.
          const [workbench, sources] = await Promise.all([
            call('/workbench?scope=global'),
            call('/sources').catch(() => null),
          ])
          patch(current => {
            if (request !== workbenchRequest.current || current.sessionId !== workbench.sessionId) return current
            const run = workbench.runs?.find(item => item.id === current.detail?.id)
            const detail = run ? { ...run, report: run.reportTruncated && current.detail.report?.startsWith(run.report) ? current.detail.report : run.report } : current.detail
            return { ...current, workbench, workbenchError: '', detail, sourceState: sources ?? current.sourceState,
              sourceBindings: sources?.bindings ?? current.sourceBindings,
              workspaceSuggestion: Object.hasOwn(workbench, 'workspaceSuggestion') ? workbench.workspaceSuggestion : current.workspaceSuggestion }
          })
        } catch (error) {
          if (request === workbenchRequest.current) patch(current => current.sessionId === sessionId
            ? { ...current, workbenchError: friendlyError(error).message } : current)
          throw error
        }
      }

      function applyRouter(current, router) {
        if (!router || router.revision < current.routerRevision) return current
        return { ...current, routerRevision: router.revision, messages: mergeRouterMessages(current.messages, router.messages ?? []),
          contextFacts: router.facts ?? [], typing: router.pending > 0,
          routerPlanExecution: router.planExecution ?? null,
          workspaceSuggestion: Object.hasOwn(router, 'workspaceSuggestion') ? router.workspaceSuggestion : current.workspaceSuggestion }
      }

      async function refreshRouter() {
        const router = await call('/router')
        patch(current => applyRouter(current, router))
      }

      const taskStates = model.runs.map(run => `${run.id}:${run.status}:${(run.attention ?? []).map(item => item.id).join(',')}`).join(';')
      const decisions = model.goals.flatMap(goal => (goal.decisions ?? []).map(item => item.id)).join(',')
      const pendingApprovals = model.approvals.map(entry => entry.id).join(',')
      react.useEffect(() => {
        if (model.phase !== 'ready') return undefined
        const refresh = () => {
          refreshWorkbench().catch(() => {})
          refreshRouter().catch(() => {})
        }
        refresh()
        const timer = setInterval(refresh, 8000)
        return () => clearInterval(timer)
      }, [model.phase, model.sessionId, taskStates, pendingApprovals, decisions])

      // Connect once per attempt: wait for the relay, then follow the feed.
      react.useEffect(() => {
        let alive = true
        let source = null
        const open = async () => {
          for (let index = 0; index < RETRIES; index += 1) {
            try {
              const data = await call('/state')
              if (!alive) return
              patch(current => applyRouter({
                ...current,
                phase: 'ready',
                reason: '',
                hint: '',
                sessionId: data?.sessionId ?? null,
                capabilities: data?.capabilities ?? null,
                approvals: Array.isArray(data?.approvals) ? data.approvals : [],
                runs: Array.isArray(data?.runs) ? data.runs : [],
                goals: Array.isArray(data?.goals) ? data.goals : [],
                workspaceSuggestion: data?.workspaceSuggestion ?? data?.router?.workspaceSuggestion ?? current.workspaceSuggestion ?? null,
              }, data?.router))
              break
            } catch (error) {
              if (index === RETRIES - 1) {
                if (!alive) return
                const friendly = friendlyError(error)
                patch(current => ({ ...current, phase: 'error', reason: friendly.message, hint: friendly.hint, technicalReason: error.message }))
                return
              }
              await wait(RETRY_MS)
            }
          }
          if (!alive) return
          if (typeof EventSource === 'undefined') return
          source = new EventSource(`${API}/events`)
          source.addEventListener('console', message => {
            let frame = null
            try {
              frame = JSON.parse(message.data)
            } catch {
              return
            }
            if (frame.type === 'router.changed') {
              refreshRouter().catch(() => {})
              refreshWorkbench().catch(() => {})
            } else if (frame.type === 'notification') {
              refreshWorkbench().catch(() => {})
              if (modelRef.current.more?.panel === 'notifications') {
                actions.loadMore({ panel: 'notifications', force: true, silent: true }).catch(() => {})
              }
            } else {
              patch(current => applyFrame(current, frame))
            }
          })
        }
        open()
        return () => {
          alive = false
          source?.close()
        }
      }, [attempt])

      // Keep the newest row in view while the answer streams.
      react.useEffect(() => {
        const node = scrollRef.current
        if (node) node.scrollTop = node.scrollHeight
      }, [model.messages.length, model.goals.length, model.typing])

      // The host toast fades itself after hold + fade; this timer only sweeps
      // up when the toast surface is unavailable.
      react.useEffect(() => {
        if (!model.toast) return undefined
        const timer = setTimeout(() => patch(current => ({ ...current, toast: null })), 8000)
        return () => clearTimeout(timer)
      }, [model.toast])

      const actions = {
        refreshWorkbench: () => refreshWorkbench().catch(() => {}),
        reply: ({ message }) => patch(current => ({ ...current, reply: message ? { id: message.id, text: message.text.slice(0, 800) } : null })),
        replyRun: ({ run, phase }) => patch(current => ({
          ...current,
          reply: { id: run.id, taskId: run.id, phaseId: phase?.id, text: `补充给 ${phase?.title || run.title || run.goal || '该任务'}` },
        })),
        showInbox: ({ open }) => {
          actions.closeRun()
          patch(current => ({ ...current, inboxOpen: open }))
          if (open) return actions.openMore({ panel: 'inbox' })
        },
        focusGoal: ({ goalId }) => {
          actions.closeRun()
          patch(current => ({ ...current, inboxOpen: false, selectedGoalId: goalId }))
        },
        openTask: async ({ taskId }) => {
          const current = modelRef.current
          const base = current.workbench
          const known = base?.goals?.some(goal => goal.id === taskId) || base?.runs?.some(run => run.id === taskId)
          const data = known ? base : await call(`/workbench?q=${encodeURIComponent(taskId)}`)
          const goal = data?.goals?.find(item => item.id === taskId)
          if (goal) {
            patch(model => ({ ...model, focusedBench: known ? null : data }))
            actions.focusGoal({ goalId: taskId })
            return
          }
          const run = data?.runs?.find(item => item.id === taskId)
          if (run) await actions.openRun({ runId: run.id, owner: run.parentSessionId })
          else throw new Error('任务暂时无法打开')
        },
        openReceipt: async ({ message }) => openReceiptTarget({
          message,
          openRun: runId => actions.openRun({ runId }),
          openTask: taskId => actions.openTask({ taskId }),
          notify: text => actions.toast({ text }),
        }),
        readInbox: async () => {
          const ids = modelRef.current.workbench?.inbox?.filter(entry => !entry.read).map(entry => entry.id) ?? []
          if (!ids.length) return
          await call('/notices/read', { method: 'POST', body: JSON.stringify({ ids }) })
          await refreshWorkbench().catch(() => {})
        },
        readNotifications: async ({ ids } = {}) => mutateMore('notifications:read', async () => {
          const selected = Array.isArray(ids) ? ids.filter(id => typeof id === 'string' && id)
            : listOf(modelRef.current.more?.notifications?.inbox).filter(item => !item.read).map(item => item.id)
          if (!selected.length) return null
          const result = await call('/notices/read', { method: 'POST', body: JSON.stringify({ ids: selected }) })
          await actions.loadMore({ panel: 'notifications', force: true, silent: true })
          return result
        }),
        loadArtifacts: async ({ filters = {} }) => {
          const request = ++artifactRequest.current
          const sessionId = modelRef.current.sessionId ?? null
          const query = { q: String(filters.q ?? '').trim(), kind: String(filters.kind ?? ''), project: String(filters.project ?? ''),
            from: String(filters.from ?? ''), to: String(filters.to ?? '') }
          patch(current => ({ ...current, artifactsLoading: true, artifactsError: '', artifactsQuery: query }))
          try {
            const data = await call(`/artifacts?${artifactQuery(query)}`)
            if (request !== artifactRequest.current || sessionId !== (modelRef.current.sessionId ?? null)) return
            patch(current => ({ ...current, artifacts: Array.isArray(data?.artifacts) ? data.artifacts : [], artifactsLoading: false, artifactsError: '' }))
          } catch (error) {
            if (request === artifactRequest.current && sessionId === (modelRef.current.sessionId ?? null)) {
              patch(current => ({ ...current, artifactsLoading: false, artifactsError: friendlyError(error).message }))
            }
            throw error
          }
        },
        loadAutomation: async () => {
          const request = ++automationRequest.current
          const sessionId = modelRef.current.sessionId ?? null
          patch(current => ({ ...current, automationLoading: true, automationError: '' }))
          try {
            const data = await call('/schedules')
            if (request !== automationRequest.current || sessionId !== (modelRef.current.sessionId ?? null)) return
            patch(current => ({ ...current, automation: data ?? { sessions: [] }, automationLoading: false, automationError: '' }))
          } catch (error) {
            if (request === automationRequest.current && sessionId === (modelRef.current.sessionId ?? null)) {
              patch(current => ({ ...current, automationLoading: false, automationError: friendlyError(error).message }))
            }
            throw error
          }
        },
        openMore: ({ panel, runId }) => {
          if (!MORE_ENTRIES.some(entry => entry.id === panel) && !CONTEXT_PANELS.has(panel)) return false
          const local = panel === 'inbox' || panel === 'automation'
          patch(current => ({
            ...current,
            more: {
              ...current.more, panel, lastPanel: current.more.panel ?? panel, error: '',
              ...(local ? { loading: false } : {}),
              pairing: current.more.panel === panel ? current.more.pairing : null,
            },
            toast: null,
            inboxOpen: panel === 'inbox',
          }))
          return actions.loadMore({ panel, runId, force: true, silent: local })
        },
        closeMore: () => {
          moreRequest.current += 1
          patch(current => ({ ...current, inboxOpen: false, more: { ...current.more, panel: null, loading: false, error: '', pairing: null, lastShare: null, confirming: {} } }))
        },
        loadMore: async ({ panel, runId, force = false, silent = false }) => {
          const current = modelRef.current
          const more = current.more ?? initialMore()
          if (!MORE_ENTRIES.some(entry => entry.id === panel) && !CONTEXT_PANELS.has(panel)) return false
          if (!force && more.panel === panel && more[panel] !== null && !more.loading) return true
          const request = ++moreRequest.current
          const sessionId = current.sessionId
          if (panel === 'plan') {
            const run = current.detail?.id === runId ? current.detail
              : (current.workbench?.runs ?? []).find(item => item.id === runId) ?? (current.runs ?? []).find(item => item.id === runId) ?? latestRun(current)
            patch(value => ({ ...value, more: { ...value.more, panel, loading: false, error: '', planRunId: run?.id ?? null } }))
            return true
          }
          patch(value => ({ ...value, more: { ...value.more, panel, ...(!silent ? { loading: true } : {}), error: '' } }))
          try {
            let data
            if (panel === 'artifacts') {
              await actions.loadArtifacts({ filters: current.artifactsQuery ?? {} })
              if (request !== moreRequest.current || sessionId !== (modelRef.current.sessionId ?? null)) return false
              patch(value => ({ ...value, more: { ...value.more, panel, loading: false, error: '' } }))
              return true
            }
            if (panel === 'inbox') {
              await actions.refreshWorkbench()
              if (request !== moreRequest.current || sessionId !== (modelRef.current.sessionId ?? null)) return false
              patch(value => ({ ...value, more: { ...value.more, panel, loading: false, error: '' } }))
              return true
            }
            if (panel === 'automation') {
              await actions.loadAutomation()
              if (request !== moreRequest.current || sessionId !== (modelRef.current.sessionId ?? null)) return false
              patch(value => ({ ...value, more: { ...value.more, panel, loading: false, error: '' } }))
              return true
            }
            if (panel === 'notifications') {
              const [center, preference] = await Promise.all([call('/notifications'), call('/notifications/preferences')])
              data = { ...center, preferences: preference?.preferences ?? center?.preferences, revision: preference?.revision ?? center?.revision }
            } else if (panel === 'memory') {
              const query = String(more.memoryQuery ?? '').trim()
              data = await call(`/memory?${query ? `search=${encodeURIComponent(query)}&` : ''}pageSize=50`)
            } else if (panel === 'repo-wiki') {
              const projectPath = String(more.repoWikiPath || modelRef.current.project?.cwd || '').trim()
              if (!projectPath) throw new Error('请先选择工作区或填写仓库绝对路径。')
              data = await call(`/repo-wiki?action=status&project=${encodeURIComponent(projectPath)}`)
            } else if (panel === 'evidence') {
              const target = runId ?? current.detail?.id ?? latestRun(current)?.id ?? ''
              if (!target) {
                patch(value => ({ ...value, more: { ...value.more, loading: false, evidenceRunId: '', evidence: { cards: [], summary: { total: 0 } } } }))
                return true
              }
              data = await call(`/runs/${encodeURIComponent(target)}/evidence?limit=100`)
              if (request === moreRequest.current && sessionId === (modelRef.current.sessionId ?? null)) {
                patch(value => ({ ...value, more: { ...value.more, evidenceRunId: target } }))
              }
            } else {
              const route = {
                capabilities: '/capabilities', runtime: '/runtime-view', cost: '/cost',
                profiles: '/profiles?includeDisabled=true', device: '/device/status', shares: '/shares',
                market: `/market${String(more.marketQuery ?? '').trim() ? `?query=${encodeURIComponent(String(more.marketQuery).trim())}` : ''}`,
                'cloud-worker': '/cloud-worker', automations: '/automations',
              }[panel]
              data = await call(route)
            }
            if (request !== moreRequest.current || sessionId !== (modelRef.current.sessionId ?? null)) return false
            const key = { 'cloud-worker': 'cloudWorker', device: 'devices', 'repo-wiki': 'repoWiki' }[panel] ?? panel
            patch(value => ({
              ...value,
              more: {
                ...value.more, panel, loading: false, error: '', [key]: data,
                ...(panel === 'profiles' ? { profileDraft: value.more.profileDraft?.dirty
                  ? value.more.profileDraft : assistantDraftFromProfile(globalAssistantOf(data)) } : {}),
                ...(panel === 'evidence' && runId ? { evidenceRunId: runId } : {}),
              },
            }))
            return true
          } catch (error) {
            if (request !== moreRequest.current || sessionId !== (modelRef.current.sessionId ?? null)) return false
            const phaseTwo = MORE_ENTRIES.find(entry => entry.id === panel)?.phase === 2
            const friendly = friendlyError(error)
            const message = phaseTwo && [404, 501, 503].includes(error.status)
              ? `服务暂不可用：${friendly.message}` : friendly.message
            patch(value => ({ ...value, more: { ...value.more, loading: false, error: message } }))
            throw error
          }
        },
        saveNotifications: async ({ patch: preferences }) => mutateMore('notifications', async () => {
          const saved = await call('/notifications/preferences', { method: 'PATCH', body: JSON.stringify(preferences) })
          const center = await call('/notifications')
          patch(current => ({ ...current, more: { ...current.more, notifications: { ...center, preferences: saved?.preferences ?? center?.preferences, revision: saved?.revision ?? center?.revision } } }))
          return saved
        }),
        capabilityAction: async ({ name, action, enabled, server, cwd, expectedSettingsRevision }) => mutateMore(`capability:${name}:${action}`, async () => {
          const payload = { name, ...(action === 'setEnabled' ? { enabled, expectedSettingsRevision } : {}),
            ...(action === 'add' ? { server, expectedSettingsRevision } : {}),
            ...(action === 'setSkillEnabled' ? { enabled } : {}),
            ...(action === 'loadSkill' && cwd ? { cwd } : {}) }
          const result = await call('/capabilities', { method: 'POST', body: JSON.stringify({ action, ...payload }) })
          patch(current => ({ ...current, more: { ...current.more, capabilityResult: result,
            ...(action === 'loadSkill' ? { loadedSkill: result } : {}) } }))
          return result
        }, ['setEnabled', 'add', 'setSkillEnabled'].includes(action) ? 'capabilities' : null),
        updateMcpDraft: ({ patch: mcpPatch }) => patch(current => ({ ...current, more: { ...current.more,
          mcpDraft: { ...current.more.mcpDraft, ...mcpPatch } } })),
        searchMemory: async ({ query = '' }) => {
          const request = ++memoryRequest.current
          const normalized = String(query).trim()
          patch(current => ({ ...current, more: { ...current.more, memoryQuery: normalized, busy: { ...current.more.busy, memory: true }, error: '' } }))
          try {
            const data = await call(`/memory?${normalized ? `search=${encodeURIComponent(normalized)}&` : ''}pageSize=50`)
            if (request !== memoryRequest.current) return false
            patch(current => ({ ...current, more: { ...current.more, memory: data, busy: omitKey(current.more.busy, 'memory'), error: '' } }))
            return true
          } catch (error) {
            if (request === memoryRequest.current) patch(current => ({ ...current, more: { ...current.more, busy: omitKey(current.more.busy, 'memory'), error: friendlyError(error).message } }))
            throw error
          }
        },
        updateRepoWikiPath: ({ path }) => patch(current => ({ ...current, more: { ...current.more,
          repoWikiPath: String(path ?? ''), repoWiki: null, repoWikiCard: null } })),
        generateRepoWiki: async ({ force = false } = {}) => mutateMore('repo-wiki', async () => {
          const projectPath = String(modelRef.current.more?.repoWikiPath || modelRef.current.project?.cwd || '').trim()
          if (!projectPath) throw new Error('请先选择工作区或填写仓库绝对路径。')
          const snapshot = await call('/repo-wiki', { method: 'POST', body: JSON.stringify({ action: 'generate', projectPath, force }) })
          patch(current => ({ ...current, more: { ...current.more, repoWikiPath: projectPath,
            repoWiki: snapshot, repoWikiCard: null, error: '' } }))
          return snapshot
        }),
        searchRepoWiki: async ({ query = '' } = {}) => mutateMore('repo-wiki', async () => {
          const projectPath = String(modelRef.current.more?.repoWikiPath || modelRef.current.project?.cwd || '').trim()
          if (!projectPath) throw new Error('请先选择工作区或填写仓库绝对路径。')
          const normalized = String(query).trim()
          const result = await call(`/repo-wiki?action=query&project=${encodeURIComponent(projectPath)}&query=${encodeURIComponent(normalized)}&limit=8`)
          patch(current => ({ ...current, more: { ...current.more, repoWikiQuery: normalized,
            repoWiki: { ...(current.more.repoWiki ?? {}), ...result } } }))
          return result
        }),
        readRepoWiki: async ({ path }) => mutateMore('repo-wiki', async () => {
          const projectPath = String(modelRef.current.more?.repoWikiPath || modelRef.current.project?.cwd || '').trim()
          if (!projectPath) throw new Error('请先选择工作区或填写仓库绝对路径。')
          const card = await call(`/repo-wiki?action=read&project=${encodeURIComponent(projectPath)}&path=${encodeURIComponent(path)}`)
          patch(current => ({ ...current, more: { ...current.more, repoWikiCard: card } }))
          return card
        }),
        linkRepoWiki: async ({ sourcePath, targetPath, kind, reason }) => mutateMore('repo-wiki', async () => {
          const projectPath = String(modelRef.current.more?.repoWikiPath || modelRef.current.project?.cwd || '').trim()
          if (!projectPath) throw new Error('请先选择工作区或填写仓库绝对路径。')
          await call('/repo-wiki', { method: 'POST', body: JSON.stringify({ action: 'link', projectPath,
            sourcePath, targetPath, kind, reason, explanation: '从仓库知识面板添加模块关系。' }) })
          const snapshot = await call(`/repo-wiki?action=status&project=${encodeURIComponent(projectPath)}`)
          patch(current => ({ ...current, more: { ...current.more, repoWiki: snapshot, repoWikiCard: null } }))
          return snapshot
        }),
        updateMemory: async ({ id, expectedRevision, patch: memoryPatch }) => mutateMore(`memory:${id}`, async () => {
          const result = await call('/memory', { method: 'POST', body: JSON.stringify({ action: 'update', id, expectedRevision, patch: memoryPatch }) })
          await actions.searchMemory({ query: modelRef.current.more?.memoryQuery ?? '' })
          return result
        }),
        forgetMemory: async ({ id, expectedRevision }) => mutateMore(`memory:${id}`, async () => {
          const result = await call('/memory', { method: 'POST', body: JSON.stringify({ action: 'forget', id, expectedRevision }) })
          await actions.searchMemory({ query: modelRef.current.more?.memoryQuery ?? '' })
          return result
        }),
        updateRuntimePanel: ({ patch: runtimePatch }) => patch(current => ({ ...current, more: { ...current.more,
          runtimeDraft: { ...current.more.runtimeDraft, ...runtimePatch } } })),
        applyRuntimeEvent: ({ event }) => patch(current => {
          if (!event || typeof event !== 'object') return current
          const runtime = current.more.runtime ?? {}
          if (event.type === 'state' && event.snapshot) {
            return { ...current, more: { ...current.more, runtime: { ...runtime, ...event.snapshot } } }
          }
          if (['action', 'current-action'].includes(event.type) && event.action) {
            const actions = [...listOf(runtime.actions)].filter(item => item.id !== event.action.id)
            actions.push(event.action)
            return { ...current, more: { ...current.more, runtime: { ...runtime, currentAction: event.action,
              actions: actions.slice(-50) } } }
          }
          return current
        }),
        runtimeAction: async ({ action, payload = {} }) => mutateMore('runtime', async () => {
          const result = await call('/runtime-view', { method: 'POST', body: JSON.stringify({ action, payload }) })
          const snapshot = await call('/runtime-view')
          patch(current => ({ ...current, more: { ...current.more, runtime: snapshot, runtimeActionResult: result } }))
          return result
        }),
        updateAssistantDraft: ({ patch: profilePatch }) => patch(current => ({ ...current, more: { ...current.more,
          profileDraft: { ...(current.more.profileDraft ?? assistantDraftFromProfile(globalAssistantOf(current.more.profiles))),
            ...profilePatch, dirty: true } } })),
        resetAssistantDraft: () => patch(current => ({ ...current, more: { ...current.more,
          profileDraft: assistantDraftFromProfile(globalAssistantOf(current.more.profiles)) } })),
        saveAssistantProfile: async () => mutateMore(`profile:${GLOBAL_ASSISTANT_ID}:save`, async () => {
          const current = modelRef.current
          const profiles = current.more.profiles ?? await call('/profiles?includeDisabled=true')
          const payload = assistantProfilePayload(current.more.profileDraft ?? assistantDraftFromProfile(globalAssistantOf(profiles)), profiles)
          const result = await call('/profiles', { method: 'POST', body: JSON.stringify(payload) })
          if (!result) {
            await actions.loadMore({ panel: 'profiles', force: true, silent: true }).catch(() => {})
            return null
          }
          patch(value => {
            const listed = listOf(value.more.profiles, 'profiles', 'items')
            const exists = listed.some(profile => profile.id === result.id)
            const nextProfiles = exists ? listed.map(profile => profile.id === result.id ? result : profile) : [...listed, result]
            return { ...value, more: { ...value.more, profiles: nextProfiles,
              profileDraft: assistantDraftFromProfile(result) } }
          })
          return result
        }),
        toggleProfile: async ({ id, enabled }) => mutateMore(`profile:${id}`, async () => {
          const result = await call('/profiles', { method: 'POST', body: JSON.stringify({ action: 'toggle', id, enabled }) })
          return result
        }, 'profiles'),
        pairDevice: async ({ name, scopes, expiresInSeconds }) => mutateMore('device', async () => {
          const result = await call('/device/pair', { method: 'POST', body: JSON.stringify({ name, scopes, expiresInSeconds }) })
          const devices = await call('/device/status')
          patch(current => ({ ...current, more: { ...current.more, devices, pairing: result } }))
          return result
        }),
        revokeDevice: async ({ id }) => mutateMore(`device:${id}`, async () => {
          const result = await call('/device/revoke', { method: 'POST', body: JSON.stringify({ id }) })
          const devices = await call('/device/status')
          patch(current => ({ ...current, more: { ...current.more, devices } }))
          return result
        }),
        setMoreConfirm: ({ key, confirming }) => patch(current => ({ ...current, more: { ...current.more,
          confirming: { ...current.more.confirming, [key]: confirming } } })),
        updateAutomationDraft: ({ patch: draftPatch }) => patch(current => ({ ...current, more: { ...current.more,
          automationDraft: { ...current.more.automationDraft, ...draftPatch } } })),
        newAutomation: () => patch(current => ({ ...current, more: { ...current.more,
          automationEditId: null, automationDraft: automationDraftFromRule(null), automationPreview: null } })),
        editAutomation: ({ rule }) => patch(current => ({ ...current, more: { ...current.more,
          automationEditId: rule.id, automationDraft: automationDraftFromRule(rule), automationPreview: null } })),
        previewAutomation: async ({ rule }) => mutateMore('automation-preview', async () => {
          const result = await call('/automations', { method: 'POST', body: JSON.stringify({ action: 'preview', rule }) })
          patch(current => ({ ...current, more: { ...current.more, automationPreview: result } }))
          return result
        }),
        createAutomationFromText: async ({ text }) => {
          const description = String(text ?? '').trim()
          if (!description) throw new Error('请先描述要创建的自动化')
          return mutateMore('automation-from-text', async () => {
            const result = await call('/automations', { method: 'POST', body: JSON.stringify({ action: 'from-text', text: description }) })
            const rule = result?.rule ?? result?.automation ?? result
            patch(current => ({ ...current, more: { ...current.more, automationActionResult: result,
              ...(rule?.id && rule?.trigger ? { automationEditId: rule.id, automationDraft: automationDraftFromRule(rule), automationPreview: null } : {}) } }))
            return result
          }, 'automations')
        },
        saveAutomation: async ({ rule, id = null, expectedRevision = null }) => mutateMore(`automation:${id ?? 'new'}:save`, async () => {
          const action = id ? 'update' : 'create'
          const result = await call('/automations', { method: 'POST', body: JSON.stringify({
            action, ...(id ? { id, expectedRevision, patch: rule } : { rule }),
          }) })
          patch(current => ({ ...current, more: { ...current.more, automationActionResult: result,
            automationEditId: result.id, automationDraft: automationDraftFromRule(result), automationPreview: null } }))
          return result
        }, 'automations'),
        automationAction: async ({ action, id, expectedRevision = null, enabled }) => {
          const key = `automation:${id}:${action}`
          let runKey = null
          if (action === 'run-now') {
            runKey = automationRunKeys.current.get(id) ?? idempotencyKey(`manual:${id}`)
            automationRunKeys.current.set(id, runKey)
          }
          return mutateMore(key, async () => {
            const result = await call('/automations', { method: 'POST', body: JSON.stringify({
              action, id, ...(expectedRevision === null ? {} : { expectedRevision }),
              ...(typeof enabled === 'boolean' ? { enabled } : {}), ...(runKey ? { idempotencyKey: runKey } : {}),
            }) })
            if (runKey) automationRunKeys.current.delete(id)
            patch(current => ({ ...current, more: { ...current.more, automationActionResult: result,
              ...(action === 'remove' ? { automationEditId: null, automationDraft: automationDraftFromRule(null),
                automationExecutions: current.more.automationExecutions?.ruleId === id ? null : current.more.automationExecutions } : {}) } }))
            return result
          }, 'automations')
        },
        loadAutomationExecutions: async ({ id }) => mutateMore(`automation:${id}:executions`, async () => {
          const items = await call(`/automations/${encodeURIComponent(id)}/executions?limit=100`)
          patch(current => ({ ...current, more: { ...current.more, automationExecutions: { ruleId: id, items: listOf(items) } } }))
          return items
        }),
        clearAutomationExecutions: () => patch(current => ({ ...current, more: { ...current.more, automationExecutions: null } })),
        updateShareDraft: ({ patch: sharePatch }) => patch(current => ({ ...current, more: { ...current.more,
          shareDraft: { ...current.more.shareDraft, ...sharePatch } } })),
        shareArtifact: async ({ item = {}, artifactId = artifactIdOf(item), role = 'viewer', ttlMs } = {}) => {
          if (!artifactId) throw new Error('这个产物没有可分享的标识')
          return mutateMore('share', async () => {
            const result = await call('/shares', { method: 'POST', body: JSON.stringify({ action: 'create',
              share: { artifactIds: [artifactId], role, ...(Number.isSafeInteger(ttlMs) && ttlMs > 0 ? { ttlMs } : {}) } }) })
            const normalized = { ...(typeof result === 'string' ? { token: result } : result), artifactId, url: shareUrlOf(result) }
            patch(current => ({ ...current, more: { ...current.more, lastShare: normalized,
              shareDraft: { ...current.more.shareDraft, artifactId } } }))
            return result
          }, 'shares')
        },
        removeShare: async ({ id }) => mutateMore(`share:${id}:remove`, async () => {
          const result = await call('/shares', { method: 'POST', body: JSON.stringify({ action: 'remove', id }) })
          patch(current => ({ ...current, more: { ...current.more,
            lastShare: current.more.lastShare?.share?.id === id ? null : current.more.lastShare } }))
          return result
        }, 'shares'),
        updateMarketQuery: ({ query }) => patch(current => ({ ...current, more: { ...current.more, marketQuery: query } })),
        updateMarketImport: ({ patch: importPatch }) => patch(current => ({ ...current, more: { ...current.more,
          marketImport: { sourceDirectory: '', enabled: false, ...(current.more.marketImport ?? {}), ...importPatch } } })),
        searchMarket: async ({ query = '' }) => mutateMore('market', async () => {
          const result = await call('/market', { method: 'POST', body: JSON.stringify({ action: 'search', query }) })
          patch(current => ({ ...current, more: { ...current.more, market: result, marketQuery: query, marketDetail: null } }))
          return result
        }),
        marketDetail: async ({ item }) => mutateMore(`market:${item.kind}:${item.name}:detail`, async () => {
          const result = await call('/market', { method: 'POST', body: JSON.stringify({ action: 'detail',
            name: item.name, kind: item.kind, version: item.version }) })
          patch(current => ({ ...current, more: { ...current.more, marketDetail: result, marketHandoff: null } }))
          return result
        }),
        clearMarketDetail: () => patch(current => ({ ...current, more: { ...current.more, marketDetail: null } })),
        marketHandoff: async ({ item, enabled }) => mutateMore('market:install-handoff', async () => {
          try {
            const result = await call('/market', { method: 'POST', body: JSON.stringify({ action: 'install-handoff', item, enabled }) })
            patch(current => ({ ...current, more: { ...current.more, marketHandoff: result } }))
            return result
          } catch (error) {
            if (error.data) patch(current => ({ ...current, more: { ...current.more, marketHandoff: error.data } }))
            throw error
          }
        }),
        importMarketSkill: async ({ sourceDirectory, enabled }) => mutateMore('market:import', async () => {
          const result = await call('/market', { method: 'POST', body: JSON.stringify({ action: 'import', sourceDirectory, enabled }) })
          patch(current => ({ ...current, more: { ...current.more, marketImport: result } }))
          return result
        }),
        refreshCloudWorker: async () => mutateMore('cloud-worker:status', async () => {
          const result = await call('/cloud-worker')
          patch(current => ({ ...current, more: { ...current.more, cloudWorker: result } }))
          return result
        }),
        updateCloudWorkerId: ({ workerId }) => patch(current => ({ ...current, more: { ...current.more, cloudWorkerId: workerId } })),
        updateCloudWorkerDraft: ({ patch: draftPatch }) => patch(current => ({ ...current, more: { ...current.more,
          cloudDraft: { ...cloudDraftFromModel(current), ...(current.more.cloudDraft ?? {}), ...draftPatch } } })),
        submitCloudWorker: async ({ workSpec, idempotencyKey: requestedKey }) => mutateMore('cloud-worker:submit', async () => {
          const key = requestedKey || `dsh:${workSpec.run.id}:${workSpec.subtask.id}:${workSpec.attempt}`
          const result = await call('/cloud-worker', { method: 'POST', body: JSON.stringify({ action: 'submit', workSpec, idempotencyKey: key }) })
          patch(current => ({ ...current, more: { ...current.more, cloudActionResult: result, cloudWorkerId: result.workerId } }))
          await actions.refreshCloudWorker()
          return result
        }, 'cloud-worker'),
        cloudWorkerAction: async ({ action, workerId, idempotencyKey: requestedKey }) => mutateMore(`cloud-worker:${workerId}:${action}`, async () => {
          const key = requestedKey ?? (action === 'cancel' ? `cancel:${workerId}` : action === 'finalize' ? `finalize:${workerId}` : undefined)
          const result = await call('/cloud-worker', { method: 'POST', body: JSON.stringify({ action, workerId,
            ...(key ? { idempotencyKey: key } : {}) }) })
          patch(current => ({ ...current, more: { ...current.more, cloudActionResult: result } }))
          await actions.refreshCloudWorker()
          return result
        }, 'cloud-worker'),
        updateRouteDraft: ({ patch: routePatch }) => patch(current => ({ ...current, more: { ...current.more,
          routeDraft: { ...current.more.routeDraft, ...routePatch } } })),
        updateCostBudget: ({ patch: budgetPatch }) => patch(current => ({ ...current, more: { ...current.more,
          costBudgetDraft: { ...current.more.costBudgetDraft, ...budgetPatch } } })),
        saveCostBudget: async ({ currency, micros }) => mutateMore('cost', async () => {
          const result = await call('/cost', { method: 'POST', body: JSON.stringify({ action: 'budget',
            budgets: { [currency]: micros } }) })
          await actions.loadMore({ panel: 'cost', force: true, silent: true })
          return result
        }),
        suggestRoute: async ({ type, ...payload }) => {
          const result = await call('/cost', { method: 'POST', body: JSON.stringify({ action: 'route', ...payload }) })
          patch(current => ({ ...current, more: { ...current.more, routeResult: result } }))
          return result
        },
        updatePlanDraft: ({ patch: planPatch }) => patch(current => ({ ...current, more: { ...current.more,
          planDraft: { ...current.more.planDraft, ...planPatch }, planPreview: null, planApproval: null, planHandoff: null } })),
        previewCandidatePlan: async ({ type, ...payload }) => {
          patch(value => ({ ...value, more: { ...value.more, planBusy: true, planRunId: null,
            planApproval: null, planHandoff: null, error: '' } }))
          try {
            const preview = await call('/plan-preview', { method: 'POST', body: JSON.stringify({ action: 'candidate', ...payload }) })
            patch(value => ({ ...value, more: { ...value.more, planPreview: preview, planBusy: false, error: '' } }))
            return preview
          } catch (error) {
            patch(value => ({ ...value, more: { ...value.more, planBusy: false, error: friendlyError(error).message } }))
            throw error
          }
        },
        autoCandidatePlan: async ({ goal, project, constraints = '' }) => {
          const normalizedGoal = String(goal ?? '').trim()
          if (!normalizedGoal) throw new Error('请先填写目标')
          patch(value => ({ ...value, more: { ...value.more, planBusy: true, planRunId: null,
            planApproval: null, planHandoff: null, error: '' } }))
          try {
            const preview = await call('/plan-preview', { method: 'POST', body: JSON.stringify({
              action: 'auto', goal: normalizedGoal, project: project ?? null, constraints: String(constraints ?? '').trim(),
            }) })
            patch(value => ({ ...value, more: { ...value.more, planPreview: preview, planBusy: false, error: '' } }))
            return preview
          } catch (error) {
            patch(value => ({ ...value, more: { ...value.more, planBusy: false, error: friendlyError(error).message } }))
            throw error
          }
        },
        approveAndRunCandidatePlan: async () => {
          const current = modelRef.current
          const preview = current.more.planPreview
          if (preview?.kind !== 'candidate-plan-preview' || candidatePlanBlocked(preview)) throw new Error('阻塞计划或非候选计划不能运行')
          patch(value => ({ ...value, more: { ...value.more, planBusy: true, error: '',
            planHandoff: { state: 'approving', planDigest: preview.planDigest } } }))
          try {
            let approval = current.more.planApproval
            try {
              candidatePlanRouterSubmission(preview, approval, 'pending')
            } catch {
              approval = await call('/plan-preview', { method: 'POST', body: JSON.stringify({ action: 'approve', preview,
                planDigest: preview.planDigest,
                confirmations: listOf(preview.pendingConfirmations).map(item => item.id).filter(Boolean) }) })
            }
            const requestId = `plan-${globalThis.crypto.randomUUID()}`
            const submission = candidatePlanRouterSubmission(preview, approval, requestId)
            patch(value => ({ ...value, more: { ...value.more, planApproval: approval,
              planHandoff: { state: 'checking-router', planDigest: preview.planDigest, requestId } } }))
            const router = await call('/router')
            patch(value => applyRouter(value, router))
            if (!routerSupportsCandidatePlans(router)) {
              patch(value => ({ ...value, more: { ...value.more,
                planHandoff: { state: 'awaiting-router', planDigest: preview.planDigest, requestId } } }))
              return { accepted: false, approved: true, planDigest: preview.planDigest, reason: 'router-contract-unsupported' }
            }
            patch(value => ({ ...value, more: { ...value.more,
              planHandoff: { state: 'submitting', planDigest: preview.planDigest, requestId } } }))
            const result = await call('/message', { method: 'POST', body: JSON.stringify(submission) })
            if (result?.accepted !== true || result.planDigest !== preview.planDigest) {
              throw new Error('Router 未确认计划摘要；请检查任务列表，未将本次提交视为已绑定运行')
            }
            patch(value => ({ ...value, more: { ...value.more,
              planHandoff: { state: 'submitted', planDigest: preview.planDigest, requestId: result.id ?? requestId } } }))
            await refreshRouter().catch(() => {})
            return result
          } catch (error) {
            patch(value => ({ ...value, more: { ...value.more, error: friendlyError(error).message,
              planHandoff: value.more.planHandoff?.state === 'submitting'
                ? { ...value.more.planHandoff, state: 'unconfirmed' } : value.more.planHandoff } }))
            throw error
          } finally {
            patch(value => ({ ...value, more: { ...value.more, planBusy: false } }))
          }
        },
        previewPlan: async ({ runId }) => {
          const current = modelRef.current
          const run = current.detail?.id === runId ? current.detail
            : (current.workbench?.runs ?? []).find(item => item.id === runId) ?? (current.runs ?? []).find(item => item.id === runId)
          if (!run) throw new Error('找不到要预览的任务')
          patch(value => ({ ...value, more: { ...value.more, planBusy: true, planRunId: runId,
            planApproval: null, planHandoff: null, error: '' } }))
          try {
            const preview = await call('/plan-preview', { method: 'POST', body: JSON.stringify({ action: 'preview', ...planFromRun(current, run) }) })
            patch(value => ({ ...value, more: { ...value.more, planPreview: preview, planBusy: false, error: '' } }))
            return preview
          } catch (error) {
            patch(value => ({ ...value, more: { ...value.more, planBusy: false, error: friendlyError(error).message } }))
            throw error
          }
        },
        clearPlanPreview: () => patch(current => ({ ...current, more: { ...current.more,
          planPreview: null, planApproval: null, planHandoff: null, planRunId: null } })),
        selectProject: ({ project }) => patch(current => ({ ...current, project, uploadInsert: '' })),
        chooseTask: async ({ requestId, target }) => {
          await call('/router/choose', { method: 'POST', body: JSON.stringify({ requestId, target }) })
          await refreshRouter().catch(() => {})
        },
        registerProject: async ({ cwd }) => {
          const data = await call('/projects', { method: 'POST', body: JSON.stringify({ cwd }) })
          patch(current => ({ ...current, project: data.project, uploadInsert: '' }))
          await refreshWorkbench().catch(() => {})
        },
        pickProject: async () => {
          const { cwd } = await call('/projects/pick', { method: 'POST', body: '{}' })
          if (cwd) await actions.registerProject({ cwd })
        },
        openWorkbenchArtifact: async ({ run, item }) => {
          const descriptor = { ...(run ?? {}), ...(item ?? {}) }
          if (typeof descriptor.href === 'string' && /^https?:\/\//i.test(descriptor.href)) {
            if (typeof window !== 'undefined') window.open(descriptor.href, '_blank', 'noopener,noreferrer')
            return true
          }
          const runId = descriptor.runId ?? descriptor.id
          const owner = descriptor.ownerSessionId ?? descriptor.owner ?? descriptor.parentSessionId
          if (!runId) throw new Error('这个产物缺少所属任务，暂时无法预览')
          if (!await actions.openRun({ runId, owner })) throw new Error('产物所属任务已切换，请重试')
          await actions.artifact({ item: { ...descriptor, runId, owner } })
        },
        goalAction: async ({ goalId, action, body, owner }) => {
          const sessionId = owner ?? modelRef.current.sessionId
          patch(current => ({ ...current, goalBusy: true }))
          try {
            await call(`/goals/${encodeURIComponent(goalId)}/${action}?owner=${encodeURIComponent(sessionId ?? '')}`, { method: 'POST', body: JSON.stringify({ ...body, sessionId }) })
            await refreshWorkbench().catch(() => {})
          } finally {
            patch(current => ({ ...current, goalBusy: false }))
          }
        },
        sourceBind: async ({ source, instanceId, objectId, project, taskId, phaseId }) => {
          patch(current => ({ ...current, goalBusy: true }))
          try {
            await call('/sources/bind', {
              method: 'POST',
              body: JSON.stringify({
                source, instanceId, objectId, project, taskId, phaseId: phaseId || null,
                allowFollowup: true, autoStart: false,
              }),
            })
            await refreshWorkbench().catch(() => {})
          } finally {
            patch(current => ({ ...current, goalBusy: false }))
          }
        },
        sourceUnbind: async ({ id }) => {
          patch(current => ({ ...current, goalBusy: true }))
          try {
            await call('/sources/unbind', { method: 'POST', body: JSON.stringify({ id }) })
            await refreshWorkbench().catch(() => {})
          } finally {
            patch(current => ({ ...current, goalBusy: false }))
          }
        },
        instructRun: async ({ runId, text, subtaskIndex, owner }) => {
          const sessionId = owner ?? modelRef.current.sessionId
          const receipt = await call(`/runs/${encodeURIComponent(runId)}/instruction?owner=${encodeURIComponent(sessionId ?? '')}`, {
            method: 'POST',
            body: JSON.stringify({ sessionId, text, subtaskIndex, mode: subtaskIndex === null ? 'followup' : 'inject' }),
          })
          await refreshWorkbench().catch(() => {})
          if (receipt.targets?.some(target => target.status === 'failed')) throw new Error('指令未送达工作线，请查看任务详情')
          return receipt
        },
        send: async action => {
          const { reply, project } = modelRef.current
          const target = reply?.taskId ?? null
          const text = reply && !target ? `${reply.text.split(/\r?\n/).map(line => `> ${line}`).join('\n')}\n\n${action.text}` : action.text
          const payload = { text, target, phaseId: reply?.phaseId, project: target ? null : project?.cwd,
            intent: target ? 'followup' : null }
          const fingerprint = JSON.stringify(payload)
          if (sendRequest.current?.fingerprint !== fingerprint) {
            sendRequest.current = { fingerprint, id: globalThis.crypto.randomUUID() }
          }
          const id = sendRequest.current.id
          const controller = new AbortController()
          sendAbort.current = controller
          patch(current => ({ ...current, sending: true }))
          try {
            await call('/message', { method: 'POST', body: JSON.stringify({ ...payload, id }), signal: controller.signal })
            sendRequest.current = null
            patch(current => ({ ...current, reply: current.reply === reply ? null : current.reply }))
            await refreshRouter().catch(() => {})
            return true
          } finally {
            if (sendAbort.current === controller) sendAbort.current = null
            patch(current => ({ ...current, sending: false }))
          }
        },
        stopSending: () => {
          sendAbort.current?.abort()
        },
        decide: async action => {
          const { id, decision } = action
          patch(current => ({ ...current, approvalBusy: { ...current.approvalBusy, [id]: true } }))
          try {
            await call('/approval', { method: 'POST', body: JSON.stringify({ id, decision }) })
            patch(current => ({
              ...current,
              approvals: current.approvals.filter(entry => entry.id !== id),
              approvalBusy: omitKey(current.approvalBusy, id),
            }))
            await refreshWorkbench().catch(() => {})
          } catch (error) {
            // The card stays and the failure surfaces instead of vanishing.
            patch(current => ({ ...current, approvalBusy: omitKey(current.approvalBusy, id) }))
            throw error
          }
        },
        openRun: async action => {
          const request = ++detailRequest.current
          workerRequest.current += 1
          workerTarget.current = null
          previewRequest.current += 1
          const sessionId = modelRef.current.sessionId ?? null
          const sessionGeneration = sessionRequest.current.generation
          const listed = modelRef.current.workbench?.runs?.find(run => run.id === action.runId)
          const owner = action.owner ?? listed?.parentSessionId ?? sessionId
          patch(current => ({
            ...current, detail: null, detailBusy: true, detailError: '', detailTarget: { runId: action.runId, owner },
            inboxOpen: false, workerSession: null, preview: null, previewText: '', previewError: '', previewBusy: false,
          }))
          try {
            const run = await call(`/runs/${encodeURIComponent(action.runId)}?owner=${encodeURIComponent(owner ?? '')}`)
            if (request !== detailRequest.current || sessionGeneration !== sessionRequest.current.generation
              || sessionId !== (modelRef.current.sessionId ?? null)) return false
            patch(current => ({ ...current, detail: run, detailBusy: false, detailError: '', detailTarget: null }))
            return run
          } catch (error) {
            if (request !== detailRequest.current || sessionGeneration !== sessionRequest.current.generation
              || sessionId !== (modelRef.current.sessionId ?? null)) return false
            patch(current => ({ ...current, detailBusy: false, detailError: friendlyError(error).message }))
            return false
          }
        },
        retryRun: async () => {
          const target = modelRef.current.detailTarget
          return target ? (target.childId ? actions.openWorker(target) : actions.openRun(target)) : false
        },
        openWorker: async ({ runId, childId, owner: requestedOwner }) => {
          const request = ++workerRequest.current
          detailRequest.current += 1
          const sessionId = modelRef.current.sessionId ?? null
          workerTarget.current = { runId, childId }
          const listed = modelRef.current.workbench?.runs?.find(run => run.id === runId)
          const owner = requestedOwner ?? listed?.parentSessionId ?? sessionId
          let parentRun = modelRef.current.detail?.id === runId ? modelRef.current.detail : null
          patch(current => ({
            ...current,
            detail: parentRun,
            detailBusy: !parentRun,
            detailError: '',
            detailTarget: parentRun ? null : { runId, childId, owner },
            workerSession: null,
          }))
          if (!parentRun) {
            try {
              parentRun = await call(`/runs/${encodeURIComponent(runId)}?owner=${encodeURIComponent(owner ?? '')}`)
            } catch (error) {
              if (request === workerRequest.current && sessionId === (modelRef.current.sessionId ?? null)
                && workerTarget.current?.runId === runId && workerTarget.current?.childId === childId) {
                patch(current => ({ ...current, detail: null, detailBusy: false, detailError: friendlyError(error).message,
                  toast: { kind: 'err', text: friendlyError(error).message } }))
              }
              return false
            }
          }
          const workerOwner = requestedOwner ?? parentRun.parentSessionId
          let data
          try {
            data = await call(`/runs/${encodeURIComponent(runId)}/worker/${encodeURIComponent(childId)}?owner=${encodeURIComponent(workerOwner ?? '')}`)
          } catch (error) {
            if (request === workerRequest.current && sessionId === (modelRef.current.sessionId ?? null)
              && workerTarget.current?.runId === runId && workerTarget.current?.childId === childId) {
              patch(current => ({ ...current, detail: parentRun, detailBusy: false, detailError: friendlyError(error).message,
                detailTarget: { runId, childId, owner: workerOwner },
                toast: { kind: 'err', text: friendlyError(error).message } }))
            }
            return false
          }
          if (request !== workerRequest.current || sessionId !== (modelRef.current.sessionId ?? null)
            || workerTarget.current?.runId !== runId || workerTarget.current?.childId !== childId) return false
          const transcript = applyFrame(initialModel(), { type: 'stream.snapshot', records: data.records })
          patch(current => ({ ...current, detail: parentRun, detailBusy: false, detailError: '', detailTarget: null,
            workerSession: { id: childId, runId, title: data.title, transcript } }))
          return true
        },
        closeWorker: () => {
          workerRequest.current += 1
          workerTarget.current = null
          patch(current => ({ ...current, workerSession: null }))
        },
        closeRun: () => {
          detailRequest.current += 1
          workerRequest.current += 1
          workerTarget.current = null
          previewRequest.current += 1
          patch(current => ({ ...current, workerSession: null, detail: null, detailBusy: false, detailError: '', detailTarget: null,
            preview: null, previewText: '', previewError: '', previewBusy: false }))
        },
        cancelRun: async action => {
          const owner = modelRef.current.detail?.parentSessionId
          const result = await call(`/runs/${encodeURIComponent(action.runId)}/cancel`, {
            method: 'POST', body: JSON.stringify({ owner }),
          })
          patch(current => ({
            ...current,
            detail: current.detail && current.detail.id === action.runId
              ? { ...current.detail, status: result.cancelPending ? 'cancelling' : result.status }
              : current.detail,
          }))
          await refreshWorkbench().catch(() => {})
        },
        answer: async action => {
          const answer = String(action.answer ?? '').trim()
          if (!answer) return
          const owner = action.owner ?? modelRef.current.detail?.parentSessionId
          await call('/answer', {
            method: 'POST',
            body: JSON.stringify({ owner, runId: action.runId, attentionId: action.attentionId, answer }),
          })
          patch(current => ({
            ...current,
            detail: current.detail && current.detail.id === action.runId
              ? {
                ...current.detail,
                attention: (current.detail.attention ?? []).filter(item => item.id !== action.attentionId),
              }
              : current.detail,
          }))
          await refreshWorkbench().catch(() => {})
        },
        artifact: async action => {
          const item = action.item ?? {}
          const request = ++previewRequest.current
          const sessionId = modelRef.current.sessionId ?? null
          const href = String(item.href ?? item.path ?? '')
          const owner = item.owner ?? item.ownerSessionId ?? modelRef.current.detail?.parentSessionId
          const url = `${API}/artifact?path=${encodeURIComponent(href)}&runId=${encodeURIComponent(item.runId ?? '')}&owner=${encodeURIComponent(owner ?? '')}`
          const ext = href.toLowerCase().split('.').pop()
          const kind = ['md', 'markdown'].includes(ext)
            ? 'md'
            : ['html', 'htm'].includes(ext)
              ? 'html'
              : ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)
                ? 'img'
                : ext === 'pdf'
                  ? 'pdf'
                  : ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'zip', '7z', 'rar', 'exe', 'dll'].includes(ext)
                    ? 'binary'
                    : 'text'
          patch(current => ({
            ...current,
            preview: { name: item.name ?? href, url, kind, item: { ...item, owner } },
            previewText: '',
            previewError: '',
            previewBusy: kind === 'md' || kind === 'text',
          }))
          if (kind !== 'md' && kind !== 'text') return
          try {
            const res = await fetch(url, { headers: { accept: 'text/plain, text/markdown, */*' } })
            const text = await res.text()
            if (!res.ok) throw new Error(text.slice(0, 200) || `HTTP ${res.status}`)
            patch(current => current.preview?.url === url && request === previewRequest.current && sessionId === (modelRef.current.sessionId ?? null)
              ? { ...current, previewBusy: false, previewText: text, previewError: '' } : current)
          } catch (error) {
            const message = `这个产物读不出来：${friendlyError(error).message}`
            patch(current => current.preview?.url === url && request === previewRequest.current && sessionId === (modelRef.current.sessionId ?? null)
              ? { ...current, previewBusy: false, previewError: message, toast: { kind: 'err', text: message } } : current)
          }
        },
        previewError: ({ message = '这个产物读不出来' }) => patch(current => ({
          ...current, previewError: message, toast: { kind: 'err', text: message },
        })),
        retryPreview: async () => {
          const preview = modelRef.current.preview
          if (!preview) return
          const request = ++previewRequest.current
          const sessionId = modelRef.current.sessionId ?? null
          patch(current => current.preview?.url === preview.url
            ? { ...current, previewBusy: true, previewError: '', previewText: '' } : current)
          try {
            const res = await fetch(preview.url, { headers: { accept: 'text/plain, text/markdown, */*' } })
            const text = await res.text()
            if (!res.ok) throw new Error(text.slice(0, 200) || `HTTP ${res.status}`)
            patch(current => current.preview?.url === preview.url && request === previewRequest.current && sessionId === (modelRef.current.sessionId ?? null)
              ? { ...current, previewBusy: false, previewText: text, previewError: '' } : current)
          } catch (error) {
            const message = `这个产物读不出来：${friendlyError(error).message}`
            patch(current => current.preview?.url === preview.url && request === previewRequest.current && sessionId === (modelRef.current.sessionId ?? null)
              ? { ...current, previewBusy: false, previewError: message, toast: { kind: 'err', text: message } } : current)
          }
        },
        closePreview: () => {
          previewRequest.current += 1
          patch(current => ({ ...current, preview: null, previewText: '', previewError: '', previewBusy: false,
            more: { ...current.more, lastShare: null } }))
        },
        revealArtifact: async action => {
          const item = action.item ?? {}
          const owner = item.owner ?? item.ownerSessionId ?? modelRef.current.detail?.parentSessionId
          const query = `?path=${encodeURIComponent(item.href ?? item.path ?? '')}&runId=${encodeURIComponent(item.runId ?? '')}&owner=${encodeURIComponent(owner ?? '')}`
          await call(`/artifact/reveal${query}`, { method: 'POST', body: '{}' })
        },
        downloadArtifact: action => {
          const item = action.item ?? {}
          const owner = item.owner ?? item.ownerSessionId ?? modelRef.current.detail?.parentSessionId
          const url = `${API}/artifact?download=1&path=${encodeURIComponent(item.href ?? item.path ?? '')}&runId=${encodeURIComponent(item.runId ?? '')}`
            + `&owner=${encodeURIComponent(owner ?? '')}`
          if (typeof window !== 'undefined' && typeof window.open === 'function') window.open(url, '_blank', 'noopener')
        },
        openOriginalArtifact: async ({ item = {} }) => {
          if (!item.runId) throw new Error('这个产物缺少所属任务')
          return actions.openRun({ runId: item.runId, owner: item.ownerSessionId ?? item.owner ?? modelRef.current.detail?.parentSessionId })
        },
        continueArtifact: async ({ item = {} }) => {
          const cwd = typeof item.project === 'string' ? item.project : item.project?.cwd ?? modelRef.current.project?.cwd
          let created = null
          if (modelRef.current.routerRevision < 0) {
            try {
              created = await call('/session', { method: 'POST', body: JSON.stringify({ cwd }) })
            } catch (error) {
              if (error.status !== 405) throw error
            }
          }
          const name = artifactDisplayName(item, modelRef.current.detail ?? item)
          const location = item.path ?? item.href ?? ''
          const prompt = `请基于产物「${name}」继续：${location}`
          patch(current => ({ ...current,
            ...(created ? { sessionId: created.sessionId, currentId: null, typing: false,
              messages: [], approvals: [], runs: [], goals: [], detail: null, workerSession: null,
              inboxOpen: false, artifacts: [], workbench: null, workbenchError: '', automation: null,
              capabilities: created.capabilities ?? current.capabilities } : { detail: null, preview: null }),
            uploadInsert: prompt }))
          await new Promise(resolve => setTimeout(resolve, 0))
          composerApi.current?.prefill?.(prompt)
          if (created) refreshWorkbench().catch(() => {})
          return created ?? { continued: true, mode: 'router' }
        },
        upload: async action => {
          const file = action.file ?? {}
          if (file.error) throw new Error(file.error)
          patch(current => ({ ...current, uploading: true }))
          try {
            const data = await call('/upload', {
              method: 'POST',
              body: JSON.stringify({ name: file.name, data: file.data, project: action.project }),
            })
            const insert = (modelRef.current.project?.cwd ?? null) === (action.project ?? null) ? data?.path ?? '' : ''
            patch(current => ({ ...current, uploading: false, uploadInsert: insert }))
          } catch (error) {
            patch(current => ({ ...current, uploading: false }))
            throw error
          }
        },
        inserted: () => patch(current => ({ ...current, uploadInsert: '' })),
        retry: () => {
          patch(current => ({ ...current, phase: 'loading', reason: '' }))
          setAttempt(value => value + 1)
        },
        toast: action => patch(current => ({ ...current, toast: { kind: action.kind ?? 'err', text: String(action.text ?? '') } })),
        dismissToast: () => patch(current => ({ ...current, toast: null })),
      }

      const dispatch = action => {
        // The shell must survive a failed action: show it, never throw.
        const run = actions[action.type]
        if (!run) return
        const failed = error => {
          const friendly = friendlyError(error)
          patch(current => ({
            ...current,
            reason: friendly.message,
            hint: friendly.hint,
            technicalReason: error.message,
            toast: { kind: 'err', text: `${friendly.message}${friendly.hint ? ` ${friendly.hint}` : ''}` },
            phase: current.phase === 'loading' ? 'error' : current.phase,
          }))
          return false
        }
        try {
          return Promise.resolve(run(action)).then(() => true).catch(failed)
        } catch (error) {
          return Promise.resolve(failed(error))
        }
      }

      return h(Seat, { model: { ...model, scrollRef }, dispatch })
    }

    /**
     * The sidebar row's glyph. The host draws the row itself, so only the mark
     * belongs to this module; it uses the shell's icon set for the same reason
     * the panel does.
     */
    function EntryIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 16
      const host = ICONS.spark
      if (isComponent(host)) return h(host, { size })
      return h('svg', {
        viewBox: '0 0 16 16',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      }, h('path', { d: 'M8 1.6l1.7 4.7L14.4 8l-4.7 1.7L8 14.4 6.3 9.7 1.6 8l4.7-1.7z' }))
    }

    /** @param {object} ctx - client root context. */
    function apply(ctx) {
      try {
        if (!h) return
        ensureStyle()
        ctx.slots.inject('main', () => ctx.slots.register(
          { name: 'main', key: PANEL_ID },
          Panel,
        ))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
          {
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 5,
            label: PANEL_LABEL,
          },
          EntryIcon,
        ))
      } catch (error) {
        // A seat that cannot be taken must cost only this entry, never the frame.
        console.error('[dsh-superagent] the sidebar entry could not be seated', error)
      }
    }

    try {
      exports.apply = apply
      exports.inject = ['slots']
      // Exposed for the client-side click test; the panel itself uses the
      // `openReceipt` action above.
      exports.openReceiptTarget = openReceiptTarget
      exports.todaySummary = todaySummary
      exports.summarizeRunTitle = summarizeRunTitle
      exports.workbenchTasks = workbenchTasks
      exports.artifactQuery = artifactQuery
      exports.automationRecords = automationRecords
      exports.automationRuleFromDraft = automationRuleFromDraft
      exports.automationDraftFromRule = automationDraftFromRule
      exports.automationTriggerLabel = automationTriggerLabel
      exports.availableArtifacts = availableArtifacts
      exports.shareUrlOf = shareUrlOf
      exports.marketInstallCommand = marketInstallCommand
      exports.cloudWorkSpecFromDraft = cloudWorkSpecFromDraft
      exports.cloudDraftFromModel = cloudDraftFromModel
      exports.planFromRun = planFromRun
      exports.assistantDraftFromProfile = assistantDraftFromProfile
      exports.assistantProfilePayload = assistantProfilePayload
      exports.candidatePlanBlocked = candidatePlanBlocked
      exports.candidatePlanRouterSubmission = candidatePlanRouterSubmission
      exports.approvalRiskView = approvalRiskView
      exports.messageStatusRows = messageStatusRows
      exports.mergeRouterMessages = mergeRouterMessages
      exports.applySessionEvent = applySessionEvent
      exports.routerSupportsCandidatePlans = routerSupportsCandidatePlans
      exports.audioBufferToWav = audioBufferToWav
    } catch (error) {
      console.error('[dsh-superagent] client exports could not be published', error)
    }
    return exports
  },
})
