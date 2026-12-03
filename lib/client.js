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
    /**
     * First-run example: a read-only goal on the repository the panel was opened
     * from. It splits into parallel lines on its own, writes nothing, and ends in
     * one merged note, so a new user sees what a run looks like without having to
     * invent a goal or approve a workspace write.
     */
    const EXAMPLE_GOAL = [
      '先跑一遍看看：读这个仓库，同时做三件事，结论直接写在回答里，不要改任何文件。',
      '1) 列出主要模块和入口，各自负责什么；',
      '2) 说清发布流程：版本号在哪改、怎么打包、怎么发；',
      '3) 给出跑测试的命令，并指出新环境最容易踩的两个坑。',
      '最后合成一页上手说明，三部分各留一句结论。',
    ].join('\n')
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
      search: ui?.IconSearchOutlineRegular,
      send: ui?.IconSendOutlineRegular ?? ui?.IconSendOutlineMedium,
      stop: ui?.IconStopFillRegular ?? ui?.IconStopFillMedium,
      clock: ui?.IconClockOutlineRegular ?? ui?.IconClockOutlineMedium,
      check: ui?.IconCheckOutlineRegular ?? ui?.IconCheckOutlineMedium,
      close: ui?.IconCloseOutlineRegular ?? ui?.IconCloseOutlineMedium,
      folder: ui?.IconFolderCloseRegular ?? ui?.IconFolderCloseMedium,
      panel: ui?.IconPanelLeftOutlineRegular,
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
.dsa-body[data-rail=open]{grid-template-columns:minmax(0,1fr) clamp(300px,32%,420px)}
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
.dsa-artifact-list .dsa-artifact-meta{font-size:11px;line-height:15px}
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
  .dsa-root:has(.dsa-body[data-rail=open]) .dsa-workbench{position:absolute;top:0;right:0;bottom:0;width:clamp(300px,32cqi,420px);z-index:10}
  .dsa-root:has(.dsa-body[data-rail=open]) .dsa-workbench-tabs{padding-right:52px}
}
@container dsa-shell (max-width:820px){
  .dsa-body[data-rail=open]{grid-template-columns:minmax(0,1fr)}
  .dsa-workbench{position:absolute;grid-column:1/-1;inset:0 0 0 auto;width:min(400px,100%);z-index:10;box-shadow:var(--dsw-elevation-panel)}
  .dsa-rail-scrim{display:block;position:absolute;inset:0;z-index:9;border:0;background:color-mix(in srgb,#000 25%,transparent);cursor:pointer}
}
@container dsa-shell (max-width:480px){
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
.dsa-task-group{display:grid;gap:4px;margin:0;padding:0;border:0;min-width:0}
.dsa-task-group > h3,.dsa-task-home h2{margin:8px 4px 2px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;font-weight:500}
.dsa-task-group[hidden]{display:none}
.dsa-task-badges{display:inline-flex;align-items:center;gap:4px;flex:none}
.dsa-task-badge{padding:0 5px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
.dsa-task-badge[data-kind=error]{color:var(--dsw-alias-state-error-primary)}
.dsa-task-badge[data-kind=unread]{color:var(--dsw-alias-state-business-primary)}
.dsa-task-next{display:block;margin-top:3px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;white-space:normal;overflow-wrap:anywhere}
.dsa-task-cta{display:block;margin-top:2px;color:var(--dsw-alias-link,var(--dsw-alias-state-business-primary));font-size:12px;line-height:18px}
.dsa-task-home{display:grid;gap:8px;width:min(100%,var(--dsa-col));margin:0 auto;padding:18px 0 8px;box-sizing:border-box}
.dsa-task-home-section{display:grid;gap:6px;min-width:0;padding:12px 14px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-base))}
.dsa-task-home-section h2{margin:0}
.dsa-task-home-empty{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.dsa-task-home-more{justify-self:start;min-height:28px;padding:0 4px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;cursor:pointer}
.dsa-breadcrumb{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:17px}
.dsa-breadcrumb span:last-child{color:var(--dsw-alias-label-secondary)}
.dsa-acceptance-table{width:100%;border-collapse:collapse;font-size:12px;line-height:18px}
.dsa-acceptance-table th,.dsa-acceptance-table td{padding:7px 6px;border-bottom:.5px solid var(--dsw-alias-border-l3);text-align:left;vertical-align:top;overflow-wrap:anywhere}
.dsa-acceptance-table th{color:var(--dsw-alias-label-tertiary);font-weight:500}
.dsa-acceptance-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.dsa-error-card{display:grid;gap:8px;box-sizing:border-box;width:min(100%,var(--dsa-col));max-width:100%;margin:0 auto;padding:11px 12px;border:.5px solid var(--dsw-alias-state-error-primary);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-state-error-tertiary,var(--dsw-alias-interactive-bg-hover));color:var(--dsw-alias-label-primary)}
.dsa-error-card h3{margin:0;font-size:13px;line-height:20px;font-weight:500}
.dsa-error-card p{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.dsa-error-actions{display:flex;flex-wrap:wrap;gap:8px}
.dsa-error-card details summary{cursor:pointer;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:17px}
.dsa-error-card pre{margin:6px 0 0;max-height:220px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary);font:11px/1.6 var(--dsw-font-mono,monospace)}
@media (prefers-reduced-motion:reduce){.dsa-root *,.dsa-root *::before,.dsa-root *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}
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
.dsa-phase-reason > div{margin-top:4px;padding:6px 8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover);white-space:pre-wrap;overflow-wrap:anywhere}
.dsa-phase-artifact{justify-self:start;padding:0;font-size:12px;line-height:18px}
.dsa-goal-more summary{cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;list-style:none}
.dsa-goal-more-actions{display:flex;flex-wrap:wrap;gap:4px 10px;padding-top:4px}
.dsa-task-stage{width:100%;justify-content:flex-start;padding-inline:4px}
.dsa-task-stage > span:first-child,.dsa-goal-phase > span:first-child{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsa-task-links{margin:0 8px 4px}
.dsa-record-actions{padding:0 4px 2px}
.dsa-record-hint{padding:0 4px 4px}
.dsa-composer-hint{padding:0 14px 4px}
.dsa-run-actions{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px}
.dsa-run-actions .dsa-stop-task{color:var(--dsw-alias-state-error-primary)}
.dsa-run-detail{display:flex;flex-direction:column;gap:14px;box-sizing:border-box;width:100%;min-width:0;padding:14px 16px 20px}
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
.dsa-receipt-badge{flex:none;padding:1px 7px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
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
.dsa-dispatch-orb{width:34px;height:34px;border-radius:10px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-state-business-primary)}
.dsa-dispatch-copy{display:grid;gap:3px;min-width:0}
.dsa-dispatch-title{display:flex;align-items:center;gap:6px;min-width:0}
.dsa-dispatch-title strong{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:normal;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;font-size:13px;line-height:20px;font-weight:500}
.dsa-dispatch-badge{flex:none;padding:0 5px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
.dsa-dispatch-meta{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.dsa-dispatch-card[data-current=true]{border-color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-interactive-bg-hover)}
.dsa-dispatch-card[data-status=running] .dsa-dispatch-meta,.dsa-dispatch-card[data-status=planning] .dsa-dispatch-meta,.dsa-dispatch-card[data-status=verifying] .dsa-dispatch-meta{color:var(--dsw-alias-state-business-primary)}
.dsa-dispatch-card[data-status=completed] .dsa-dispatch-meta,.dsa-dispatch-card[data-status=succeeded] .dsa-dispatch-meta{color:var(--dsw-alias-state-success-primary)}
.dsa-dispatch-card[data-status=failed] .dsa-dispatch-meta{color:var(--dsw-alias-state-error-primary)}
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
.dsa-send{display:grid;place-items:center;flex:none;width:34px;height:34px;border:0;border-radius:999px;cursor:pointer;transition:background-color 100ms ease}
.dsa-send:disabled{opacity:.4;cursor:default}
.dsa-send svg{width:15px;height:15px}
.dsa-send[data-mode=stop] svg{width:10px;height:10px;border-radius:2px}
.dsa-spin{width:14px;height:14px;border-radius:50%;border:2px solid color-mix(in srgb,currentColor 30%,transparent);border-top-color:currentColor;animation:dsa-spin .8s linear infinite}
@keyframes dsa-spin{to{transform:rotate(360deg)}}
.dsa-msg{padding:0}
/* User row: 70.2% of the content column, capped at 82% (MessageItem.module.css:20);
   the bubble itself is the host UserMessageBubble — this width is its owner's. */
.dsa-user{display:flex;flex-direction:column;align-items:flex-end;gap:8px;width:100%;min-width:0;margin-bottom:8px}
.dsa-user > *{width:100%;max-width:100%;min-width:0}
.dsa-bubble{box-sizing:border-box;max-width:100%;padding:12px 16px;border-radius:12px;background:var(--dsw-specific-bubble);color:var(--dsw-alias-label-primary);font-size:14px;line-height:24px;white-space:pre-wrap;word-break:break-word}
.dsa-bubble[data-pending=true]{opacity:.6}
.dsa-read-receipt{margin-top:-4px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.dsa-assistant{display:flex;flex-direction:column;align-items:flex-start;gap:8px;margin-bottom:8px;font-size:var(--dsh-content-font-size,14px);line-height:calc(24px + var(--dsh-content-font-delta,0px));overflow-wrap:anywhere}
.dsa-assistant-bubble{box-sizing:border-box;width:100%;max-width:100%;padding:0;border:0;border-radius:0;background:transparent;color:var(--dsw-alias-label-primary);font-size:14px;line-height:24px;overflow-wrap:anywhere}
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
.dsa-rowtime{flex:none;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);margin-inline-end:-1px}
.dsa-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;height:100%;padding:24px;text-align:center}
.dsa-note{font-size:14px;line-height:22px;color:var(--dsw-alias-label-secondary)}
.dsa-hint{font-size:12px;line-height:18px;color:var(--dsw-alias-label-caption)}
.dsa-send-failure{color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}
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
.dsa-session-meta,.dsa-session-row .dsa-rowtime{flex:none;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}
.dsa-detail-sec{display:flex;flex-direction:column;gap:6px;padding-top:8px}
.dsa-detail-label{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}
.dsa-detail-q{font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary);white-space:pre-wrap}
.dsa-decision-summary{font-size:14.5px;line-height:23px;font-weight:600;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.dsa-decision-impact{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dsa-decision-details{margin-top:2px}
.dsa-decision-details > summary{cursor:pointer;list-style:none;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dsa-decision-details > summary::-webkit-details-marker{display:none}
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
.dsa-attention-card{display:flex;flex-direction:column;gap:9px;overflow-wrap:anywhere;box-sizing:border-box;width:100%;padding:14px 16px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-card-fill)}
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

/* Three-column workspace. These rules intentionally own the
   plugin surface geometry while the host still owns the outer window. */
.dsa-root{
  --dsh-ws-bg:#151517;--dsh-ws-sidebar:#1B1B1C;--dsh-ws-panel:#212123;--dsh-ws-card:#212123;
  --dsh-ws-card-hover:#2C2C2E;--dsh-ws-line:rgba(255,255,255,.12);--dsh-ws-line-soft:rgba(255,255,255,.12);
  --dsh-ws-text:#F9FAFB;--dsh-ws-muted:#CFD3D6;--dsh-ws-faint:#ADB2B8;--dsh-ws-blue:var(--dsw-alias-state-business-primary);
  --dsh-ws-green:var(--dsw-alias-state-success-primary,#22C55E);--dsh-ws-red:#F25A5A;--dsh-ws-amber:#F25A5A;
  --dsh-ws-input:#2C2C2E;--dsh-ws-selected:#43454A;--dsh-ws-primary:#F9FAFB;--dsh-ws-primary-text:#0F1115;
  display:grid;grid-template-rows:44px minmax(0,1fr);background:var(--dsh-ws-bg);color:var(--dsh-ws-text);
  font-family:Inter,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-size:13px;line-height:20px;
}
.dsa-root button,.dsa-root input,.dsa-root textarea,.dsa-root select{font-family:inherit}
.dsa-header{grid-row:1;grid-column:1/-1;min-height:44px;height:44px;padding:0 12px;border-bottom:1px solid var(--dsh-ws-line-soft);background:var(--dsh-ws-bg)}
.dsa-header-actions{gap:6px}
.dsa-header-action,.dsa-iconbtn{color:var(--dsh-ws-muted);border-radius:7px}
.dsa-header-action:hover,.dsa-iconbtn:hover{background:var(--dsh-ws-card-hover);color:var(--dsh-ws-text)}
.dsa-header-action svg,.dsa-iconbtn svg{width:17px;height:17px}
.dsa-body{grid-row:2;grid-column:1;display:grid;grid-template-columns:224px minmax(0,1fr);grid-template-rows:minmax(0,1fr);background:var(--dsh-ws-bg)}
.dsa-body[data-rail=open]{grid-template-columns:224px minmax(0,1fr) clamp(300px,32%,420px)}
.dsa-sidebar{grid-column:1;grid-row:1;min-width:0;min-height:0;display:flex;flex-direction:column;background:var(--dsh-ws-sidebar);border-right:1px solid var(--dsh-ws-line-soft);overflow:hidden}
.dsa-sidebar-top{display:flex;align-items:center;gap:9px;min-height:52px;padding:10px 12px 8px}
.dsa-sidebar-brand{display:grid;place-items:center;width:28px;height:28px;border-radius:8px;background:#262629;color:#fff;font-size:12px;font-weight:700;letter-spacing:-.5px;box-shadow:inset 0 0 0 1px #353538}
.dsa-sidebar-brand-copy{min-width:0;flex:1}
.dsa-sidebar-brand-copy strong{display:block;font-size:13px;line-height:17px;font-weight:600;white-space:nowrap}
.dsa-sidebar-brand-copy span{display:block;color:var(--dsh-ws-faint);font-size:10px;line-height:14px}
.dsa-sidebar-new{display:flex;align-items:center;gap:9px;width:calc(100% - 16px);min-height:36px;margin:2px 8px 10px;padding:0 10px;border:1px solid #343438;border-radius:8px;background:#202022;color:var(--dsh-ws-text);font-size:13px;text-align:left;cursor:pointer}
.dsa-sidebar-new:hover{background:#29292c;border-color:#444449}
.dsa-sidebar-new .dsa-glyph{width:16px;height:16px;color:#c9c9cc}
.dsa-sidebar-nav{display:grid;gap:2px;padding:0 8px 12px;border-bottom:1px solid var(--dsh-ws-line-soft)}
.dsa-sidebar-link{display:flex;align-items:center;gap:10px;width:100%;min-height:36px;padding:0 10px;border:0;border-radius:7px;background:transparent;color:var(--dsh-ws-muted);font-size:13px;line-height:20px;text-align:left;cursor:pointer}
.dsa-sidebar-link:hover{background:#202022;color:var(--dsh-ws-text)}
.dsa-sidebar-link[aria-current=page]{background:#26262a;color:var(--dsh-ws-text)}
.dsa-sidebar-link .dsa-glyph{width:17px;height:17px;flex:none;color:#9a9a9f}
.dsa-sidebar-link[aria-current=page] .dsa-glyph{color:#d6d6da}
.dsa-sidebar-link .dsa-sidebar-tag{margin-left:auto;padding:0 5px;border-radius:4px;background:#2b6fd6;color:#fff;font-size:9px;line-height:15px}
.dsa-sidebar-scroll{flex:1;min-height:0;overflow-y:auto;padding:12px 8px 8px}
.dsa-sidebar-section{margin-bottom:16px}
.dsa-sidebar-heading{display:flex;align-items:center;gap:6px;margin:0 8px 6px;color:var(--dsh-ws-faint);font-size:11px;line-height:17px;font-weight:500}
.dsa-sidebar-heading button{margin-left:auto;width:22px;height:22px;border:0;border-radius:5px;background:transparent;color:var(--dsh-ws-faint);cursor:pointer}
.dsa-sidebar-count{margin-left:auto;color:var(--dsh-ws-faint);font-size:11px;line-height:16px}
.dsa-sidebar-heading button:hover{background:#26262a;color:var(--dsh-ws-text)}
.dsa-sidebar-project,.dsa-sidebar-task{display:flex;align-items:center;gap:8px;width:100%;min-height:32px;padding:4px 9px;border:0;border-radius:6px;background:transparent;color:var(--dsh-ws-muted);font-size:12px;line-height:18px;text-align:left;cursor:pointer}
.dsa-sidebar-project:hover,.dsa-sidebar-task:hover{background:#202022;color:var(--dsh-ws-text)}
.dsa-sidebar-project .dsa-glyph,.dsa-sidebar-task .dsa-glyph{width:14px;height:14px;flex:none;color:#77777d}
.dsa-sidebar-project span,.dsa-sidebar-task span{min-width:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;white-space:normal;overflow-wrap:anywhere}
.dsa-sidebar-task{padding-left:12px}
.dsa-sidebar-task .dsa-sidebar-dot{width:5px;height:5px;margin:0 5px;flex:none;border-radius:50%;background:#5b5b61}
.dsa-sidebar-task[data-active=true] .dsa-sidebar-dot{background:var(--dsh-ws-blue);box-shadow:0 0 0 3px rgba(91,157,255,.12)}
.dsa-sidebar-task[data-status=completed] .dsa-sidebar-dot{background:var(--dsh-ws-green)}
.dsa-sidebar-task[data-status=failed] .dsa-sidebar-dot{background:var(--dsh-ws-red)}
.dsa-sidebar-bottom{flex:none;padding:9px;border-top:1px solid var(--dsh-ws-line-soft)}
.dsa-sidebar-user{display:flex;align-items:center;gap:9px;width:100%;padding:7px;border:0;border-radius:7px;background:transparent;color:var(--dsh-ws-text);text-align:left;cursor:pointer}
.dsa-sidebar-user:hover{background:#222224}
.dsa-sidebar-avatar{display:grid;place-items:center;width:27px;height:27px;border-radius:50%;background:linear-gradient(135deg,#4e7cff,#9a6cff);color:#fff;font-size:11px;font-weight:600}
.dsa-sidebar-user-copy{min-width:0;flex:1}
.dsa-sidebar-user-copy strong{display:block;font-size:12px;line-height:16px;font-weight:500}
.dsa-sidebar-user-copy span{display:block;color:var(--dsh-ws-faint);font-size:10px;line-height:14px}
.dsa-glyph{display:inline-block;flex:none;vertical-align:middle}
.dsa-sidebar-scrim{display:none}
.dsa-root[data-sidebar=open] .dsa-sidebar-scrim{display:block}
.dsa-mobile-workbench{display:none}
.dsa-main{grid-column:2;grid-row:1;background:var(--dsh-ws-bg)}
.dsa-scroll{padding:0 34px;scrollbar-gutter:stable}
.dsa-flow{--dsa-col:760px;padding:24px 0 12px}
.dsa-msg{padding:0;margin-bottom:22px}
.dsa-user{margin-bottom:24px}
.dsa-read-receipt{margin-top:2px;color:#68686d;font-size:11px}
.dsa-assistant{gap:10px;margin-bottom:24px;font-size:13px;line-height:22px}
.dsa-md-content{gap:10px}
.dsa-md-paragraph{line-height:22px}
.dsa-md-heading{margin-top:8px;color:var(--dsw-alias-label-primary);font-size:14px;line-height:22px}
.dsa-md-list{gap:4px}
.dsa-md-inline-code{border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsa-md-code-block{border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-base)}
.dsa-md-code-block pre{padding:12px 14px;color:var(--dsw-alias-label-primary);font-size:12px}
.dsa-process-details{max-width:100%;color:var(--dsw-alias-label-secondary);font-size:12px}
.dsa-process-details summary{display:flex;align-items:center;gap:7px;width:fit-content;min-height:28px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-tertiary)}
.dsa-process-details summary::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-business-primary)}
.dsa-process-body{border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-interactive-bg-hover)}
.dsa-rowitem{height:34px;border-radius:6px;font-size:12px}
.dsa-rowitem:hover{background:#242427}
.dsa-typing{padding:2px 0 8px;color:var(--dsh-ws-muted);font-size:12px}
.dsa-compose-area{width:100%;padding:0 0 14px}
.dsa-empty-title{margin-bottom:18px;font-size:22px;line-height:30px;font-weight:550;letter-spacing:-.3px}
.dsa-composer{--dsa-side:34px;padding:4px var(--dsa-side) 6px;background:var(--dsh-ws-bg)}
.dsa-card{max-width:calc(var(--dsa-col) + 8px);padding:10px 10px 8px;border:1px solid #333336;border-radius:18px;background:#202022;box-shadow:0 8px 28px rgba(0,0,0,.22)}
.dsa-card:focus-within{border-color:#4a4a50;box-shadow:0 0 0 2px rgba(91,157,255,.12),0 8px 28px rgba(0,0,0,.22);outline:0}
.dsa-input{min-height:42px;max-height:180px;padding:3px 7px 4px;font-size:13px;line-height:21px}
.dsa-input::placeholder{color:#818186}
.dsa-row{padding:0 2px}
.dsa-trailing{gap:9px}
.dsa-add{width:28px;height:28px;border:1px solid #353539;border-radius:50%;background:transparent;color:#b8b8bd}
.dsa-add:hover:not(:disabled){background:#2d2d31;border-color:#48484d}
.dsa-project-chip{max-width:180px;min-height:28px;border:1px solid #343438;border-radius:7px;background:#252528;color:#aaaab0;font-size:11px}
.dsa-composer-hint{padding:5px 3px 0;color:#65656b;font-size:10px;text-align:right}
.dsa-compose-menu,.dsa-workspace-picker{border:1px solid #38383d;border-radius:10px;background:#202022;box-shadow:0 18px 48px rgba(0,0,0,.5)}
.dsa-compose-menu-item{min-height:34px;border-radius:6px;font-size:12px}
.dsa-compose-menu-item:hover:not(:disabled){background:#2b2b2f}
.dsa-task-receipt-card{border:1px solid var(--dsh-ws-line);border-radius:10px;background:#1a1a1c;overflow:hidden}
.dsa-task-receipt-main{padding:12px}
.dsa-receipt-icon{width:32px;height:32px;border:1px solid #343438;border-radius:8px;background:#242427;color:#a9a9af}
.dsa-receipt-heading strong{font-size:13px;line-height:20px;font-weight:550}
.dsa-receipt-badge{border:1px solid #38383d;background:#262629;color:#aaaab0;font-size:11px}
.dsa-receipt-text{color:#a4a4aa;font-size:12px;line-height:19px}
.dsa-receipt-meta{color:#77777d}
.dsa-dispatch-strip{gap:8px}
.dsa-dispatch-card{grid-template-columns:30px minmax(0,1fr) 12px;padding:10px;border:1px solid var(--dsh-ws-line);border-radius:9px;background:#1a1a1c}
.dsa-dispatch-orb{width:30px;height:30px;border-radius:8px;background:#27272b;color:var(--dsh-ws-blue)}
.dsa-dispatch-title strong{font-size:12px;line-height:18px;font-weight:500}
.dsa-dispatch-badge{background:#2c2c30;color:#a3a3a9;font-size:11px}
.dsa-dispatch-meta{color:#77777d;font-size:11px}
.dsa-approval{border:1px solid #3b3428;border-radius:10px;background:#201d18}
.dsa-approval-bar{padding:10px 12px 3px;color:var(--dsh-ws-amber);font-size:11px}
.dsa-approval-main{padding:0 12px 11px}
.dsa-approval-title{font-size:13px;font-weight:550}
.dsa-approval-actions{justify-content:flex-start}
.dsa-chip{height:29px;border:1px solid #3a3a3f;background:#29292c;color:#d4d4d8;font-size:11px}
.dsa-chip:hover{background:#333337}
.dsa-error-card{border:1px solid #4a2d2d;border-radius:10px;background:#241a1a;color:#f0f0f2}
.dsa-error-card h3{font-size:13px}
.dsa-error-card p{color:#c7a3a3;font-size:12px}
.dsa-workbench{grid-column:3;grid-row:1;border-left:1px solid var(--dsh-ws-line-soft);background:var(--dsh-ws-panel)}
.dsa-body[data-rail=closed] .dsa-workbench{display:none}
.dsa-workbench-tabs{height:44px;padding:0 12px;border-bottom:1px solid var(--dsh-ws-line-soft)}
.dsa-workbench-tab{height:44px;border-bottom:2px solid transparent;color:#8d8d93;font-size:12px}
.dsa-workbench-tab[aria-selected=true]{border-bottom-color:#d8d8dc;color:#ececef}
.dsa-workbench-scroll{padding:14px 14px 22px}
.dsa-workbench-overview{margin-bottom:16px;padding:12px;border:1px solid #303034;border-radius:10px;background:linear-gradient(145deg,#202023,#1a1a1d)}
.dsa-overview-current{gap:8px}
.dsa-overview-status{padding:0;color:#9b9ba2;font-size:11px}
.dsa-overview-task{display:grid;grid-template-columns:minmax(0,1fr) 14px;grid-template-areas:"title icon" "meta icon";gap:4px 8px;width:100%;padding:0;border:0;background:transparent;color:inherit;text-align:left;cursor:pointer}
.dsa-overview-task-title{grid-area:title;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;font-size:13px;line-height:19px;font-weight:550}
.dsa-overview-task-meta{grid-area:meta;color:#7e7e85;font-size:11px;line-height:16px}
.dsa-overview-task > svg{grid-area:icon;align-self:center;color:#77777e}
.dsa-workbench-artifacts{margin:0 0 14px;padding-bottom:12px;border-bottom:1px solid #28282c}
.dsa-workbench-artifacts h3{margin:0 4px 5px;color:#7f7f86;font-size:11px;line-height:17px;font-weight:500}
.dsa-task-search{height:32px;margin-bottom:14px;padding:0 10px;border:1px solid #303034;border-radius:8px;background:#1d1d20;color:#e5e5e8;font-size:12px}
.dsa-task-search::placeholder{color:#6e6e74}
.dsa-task-group > h3,.dsa-task-home h2{margin:16px 4px 7px;color:#77777d;font-size:11px;line-height:17px;font-weight:500}
.dsa-task-group:first-of-type > h3{margin-top:0}
.dsa-task-row{min-height:40px;padding:7px 8px;border:1px solid transparent;border-radius:8px}
.dsa-task-row:hover{border-color:#2d2d31;background:#202023}
.dsa-task-row[data-current=true]{border-color:#34343a;background:#232327}
.dsa-task-label > span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;font-size:12px;line-height:18px;font-weight:450}
.dsa-task-label > .dsa-hint{font-size:10px;line-height:16px}
.dsa-rowtime{font-size:11px}
.dsa-task-next{font-size:11px;line-height:17px}
.dsa-task-cta{font-size:11px}
.dsa-task-stages{margin-left:14px;padding-left:12px}
.dsa-phase-row{padding:9px 0}
.dsa-phase-title{font-size:12px;line-height:18px}
.dsa-phase-meta{font-size:11px;line-height:16px}
.dsa-file-card{min-height:34px;padding:6px 4px;border-radius:6px;color:#c8c8cd;font-size:12px}
.dsa-file-card:hover{background:#232327}
.dsa-file-icon{width:22px;height:22px;background:transparent;color:#8fb7ff}
.dsa-workbench-section h3{color:#8d8d93;font-size:12px}
.dsa-workbench-empty{color:#74747a;font-size:12px}
.dsa-run-detail{padding:16px 16px 24px}
.dsa-run-detail-head h2{font-size:15px;line-height:22px;font-weight:550}
.dsa-run-section h3{color:#8a8a90;font-size:11px}
.dsa-run-summary p{font-size:13px;line-height:21px}
.dsa-run-technical{border-top-color:#2b2b2f}
.dsa-run-raw,.dsa-run-report pre{border:1px solid #2b2b2f;background:#121214;color:#aaaab1}
.dsa-acceptance-table{font-size:11px}
.dsa-acceptance-table th,.dsa-acceptance-table td{border-bottom-color:#2b2b2f}
.dsa-attention-card{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-card-fill)}
.dsa-attention-title{color:#c8a86a;font-size:11px}
.dsa-attention-desc{color:#d6c5a4;font-size:12px}
.dsa-answer-input{height:32px;border:1px solid #35353a;border-radius:7px;background:#1c1c1f;color:#e6e6e9;font-size:12px}
.dsa-answer-input:focus{border-color:#527fd1}
.dsa-toast{border:1px solid #35353a;background:#242427;color:#d9d9de}
.dsa-empty{background:var(--dsh-ws-bg)}
.dsa-note{color:#c9c9cf}
.dsa-hint{color:#74747a}

@container dsa-shell (min-width:821px){
  .dsa-root:has(.dsa-body[data-rail=open]) .dsa-workbench{position:relative;top:auto;right:auto;bottom:auto;width:auto;z-index:auto;box-shadow:none}
  .dsa-root:has(.dsa-body[data-rail=open]) .dsa-workbench-tabs{padding-right:12px}
}
@container dsa-shell (max-width:1180px){
  .dsa-body[data-rail=closed]{grid-template-columns:minmax(0,1fr)}
  .dsa-body[data-rail=open]{grid-template-columns:minmax(0,1fr) minmax(300px,34%)}
  .dsa-sidebar{position:absolute;top:0;bottom:0;left:0;z-index:30;width:224px;box-shadow:18px 0 48px rgba(0,0,0,.5);transform:translateX(-102%);transition:transform .18s ease}
  .dsa-root[data-sidebar=open] .dsa-sidebar{transform:none}
  .dsa-sidebar-scrim{position:absolute;inset:0;z-index:29;border:0;background:rgba(0,0,0,.48)}
  .dsa-main{grid-column:1}
  .dsa-workbench{grid-column:2}
  .dsa-mobile-workbench{position:absolute;top:10px;right:12px;z-index:8;display:grid;place-items:center;width:30px;height:30px;border:1px solid #343438;border-radius:8px;background:#202022;color:#b8b8bd}
}
@container dsa-shell (max-width:820px){
  .dsa-body,.dsa-body[data-rail=open]{grid-template-columns:minmax(0,1fr)}
  .dsa-workbench{grid-column:1;position:absolute;inset:0 0 0 auto;width:min(375px,100%);z-index:20;box-shadow:-20px 0 52px rgba(0,0,0,.55)}
  .dsa-rail-scrim{display:block;position:absolute;inset:0;z-index:19;border:0;background:rgba(0,0,0,.42)}
  .dsa-scroll,.dsa-composer{padding-inline:20px}
  .dsa-composer{--dsa-side:20px}
  .dsa-flow{--dsa-col:100%}
}
@container dsa-shell (max-width:480px){
  .dsa-root{grid-template-rows:48px minmax(0,1fr)}
  .dsa-header{height:48px;min-height:48px;padding-inline:8px}
  .dsa-scroll,.dsa-composer{padding-inline:12px}
  .dsa-composer{--dsa-side:12px}
  .dsa-flow{padding-top:18px}
  .dsa-empty-title{font-size:20px;line-height:28px}
  .dsa-card{border-radius:16px}
  .dsa-user > *{max-width:88%}
  .dsa-workbench{width:100%}
  .dsa-dispatch-strip > [role=listitem]{flex-basis:100%}
  .dsa-composer-hint{display:none}
}

/* Low-attention default. Task, inbox and evidence details open only in the
   explicit inspector; the conversation remains the primary surface. */
.dsa-root{
  --dsa-bg:#151517;--dsa-sidebar:#1B1B1C;--dsa-input:#2C2C2E;--dsa-card:#212123;
  --dsa-border:rgba(255,255,255,.12);--dsa-text:#F9FAFB;--dsa-secondary:#CFD3D6;
  --dsa-muted:#ADB2B8;--dsa-accent:#7AAAFF;--dsa-selected:#43454A;
  --dsa-danger:#F25A5A;--dsa-success:var(--dsw-alias-state-success-primary,#22C55E);--dsa-primary:#F9FAFB;--dsa-primary-text:#0F1115;
  grid-template-rows:48px minmax(0,1fr);background:var(--dsa-bg);color:var(--dsa-text);
}
.dsa-header{height:48px;min-height:48px;padding:0 10px;border-bottom:1px solid var(--dsa-border);background:var(--dsa-bg)}
.dsa-header-action,.dsa-iconbtn{color:var(--dsa-muted)}
.dsa-header-action:hover,.dsa-iconbtn:hover{background:var(--dsa-input);color:var(--dsa-text)}
.dsa-body,.dsa-body[data-rail=closed],.dsa-body[data-rail=open]{grid-template-columns:184px minmax(0,1fr) 304px;grid-template-rows:minmax(0,1fr);background:var(--dsa-bg)}
.dsa-sidebar{background:var(--dsa-sidebar);border-right:1px solid var(--dsa-border)}
.dsa-sidebar-top{min-height:56px;padding:14px 12px}
.dsa-sidebar-brand{background:var(--dsa-primary);color:var(--dsa-primary-text);box-shadow:none}
.dsa-sidebar-brand-copy strong{color:var(--dsa-text)}
.dsa-sidebar-brand-copy span{color:var(--dsa-muted)}
.dsa-sidebar-current{display:flex;align-items:center;gap:9px;width:calc(100% - 16px);min-height:38px;margin:0 8px;padding:0 10px;border:1px solid var(--dsa-border);border-radius:8px;background:var(--dsa-selected);color:var(--dsa-text);font:inherit;font-size:12px;text-align:left}
.dsa-sidebar-current-dot{width:6px;height:6px;flex:none;border-radius:50%;background:var(--dsa-accent)}
.dsa-sidebar-more{display:flex;align-items:center;gap:10px;width:calc(100% - 16px);min-height:38px;margin:8px;padding:0 10px;border:0;border-radius:8px;background:transparent;color:var(--dsa-muted);font:inherit;font-size:12px;text-align:left;cursor:pointer}
.dsa-sidebar-more:hover{background:var(--dsa-input);color:var(--dsa-text)}
.dsa-main{grid-column:2;grid-row:1;display:flex;flex-direction:column;min-width:0;min-height:0;background:var(--dsa-bg)}
.dsa-main-head{display:flex;align-items:center;gap:10px;flex:none;min-height:54px;padding:0 22px;border-bottom:1px solid var(--dsa-border);background:var(--dsa-bg)}
.dsa-task-title{min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsa-text);font-size:15px;line-height:22px;font-weight:600}
.dsa-decision-panel{grid-column:3;grid-row:1;min-width:0;min-height:0;overflow:auto;padding:20px 16px;border-left:1px solid var(--dsa-border);background:var(--dsa-card);color:var(--dsa-text)}
.dsa-decision-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:20px;color:var(--dsa-muted);font-size:11px;line-height:17px}
.dsa-decision-head button{padding:0;border:0;background:none;color:var(--dsa-muted);font:inherit;cursor:pointer}
.dsa-decision-head button:hover{color:var(--dsa-text)}
.dsa-decision-status{display:flex;align-items:center;gap:7px;color:var(--dsa-accent);font-size:12px;line-height:18px;font-weight:600}
.dsa-decision-status[data-tone=error]{color:var(--dsa-danger)}
.dsa-decision-status[data-tone=success]{color:var(--dsa-success)}
.dsa-decision-dot{width:6px;height:6px;flex:none;border-radius:50%;background:currentColor}
.dsa-decision-question{margin:11px 0 7px;color:var(--dsa-text);font-size:17px;line-height:25px;font-weight:600;overflow-wrap:anywhere}
.dsa-decision-next{margin:0;color:var(--dsa-secondary);font-size:12px;line-height:19px;overflow-wrap:anywhere}
.dsa-decision-primary{width:100%;min-height:38px;margin-top:16px;padding:9px 12px;border:0;border-radius:9px;background:var(--dsa-primary);color:var(--dsa-primary-text);font:inherit;font-size:12px;line-height:18px;font-weight:650;cursor:pointer}
.dsa-decision-primary:hover:not(:disabled){filter:brightness(.94)}
.dsa-decision-primary:disabled{opacity:.5;cursor:default}
.dsa-decision-primary[data-tone=recovery]{background:color-mix(in srgb,var(--dsa-danger) 16%,var(--dsa-card));color:var(--dsa-danger)}
.dsa-decision-artifact{margin-top:22px;padding-top:16px;border-top:1px solid var(--dsa-border)}
.dsa-decision-artifact-label{color:var(--dsa-muted);font-size:11px;line-height:17px}
.dsa-decision-artifact-name{display:block;width:100%;margin-top:7px;padding:0;border:0;background:none;color:var(--dsa-text);font:inherit;font-size:12px;line-height:18px;font-weight:500;text-align:left;cursor:pointer;overflow-wrap:anywhere}
.dsa-decision-artifact-summary{margin-top:3px;color:var(--dsa-muted);font-size:11px;line-height:17px;overflow-wrap:anywhere}
.dsa-decision-detail-link{display:block;margin-top:20px;padding:0;border:0;background:none;color:var(--dsa-accent);font:inherit;font-size:11px;line-height:17px;cursor:pointer}
.dsa-decision-detail-link:hover{color:var(--dsa-text)}
.dsa-scroll{padding:0 22px;background:var(--dsa-bg)}
.dsa-flow{padding-top:18px}
.dsa-compose-area{padding-bottom:12px;background:var(--dsa-bg)}
.dsa-composer{--dsa-side:22px;background:var(--dsa-bg)}
.dsa-card{border:1px solid var(--dsa-border);background:var(--dsa-input);box-shadow:0 8px 24px rgba(0,0,0,.18)}
.dsa-card:focus-within{border-color:var(--dsa-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsa-accent) 14%,transparent)}
.dsa-input{color:var(--dsa-text)}
.dsa-input::placeholder{color:var(--dsa-muted)}
.dsa-bubble{background:var(--dsa-input);color:var(--dsa-text);box-shadow:none}
.dsa-root .dsa-body[data-rail=open] .dsa-workbench{position:absolute;top:0;right:0;bottom:0;width:clamp(300px,32%,420px);z-index:30;border-left:1px solid var(--dsa-border);background:var(--dsa-sidebar);box-shadow:-18px 0 48px rgba(0,0,0,.48)}
.dsa-body[data-rail=open] .dsa-rail-scrim{display:block;position:absolute;inset:0;z-index:29;border:0;background:rgba(0,0,0,.46)}
.dsa-body[data-rail=open] .dsa-sidebar{position:relative;z-index:1}
@container dsa-shell (max-width:960px){
  .dsa-body,.dsa-body[data-rail=closed],.dsa-body[data-rail=open]{grid-template-columns:60px minmax(0,1fr);grid-template-rows:54px auto minmax(0,1fr) auto}
  .dsa-sidebar{grid-column:1;grid-row:1/-1}
  .dsa-main{display:contents}
  .dsa-main-head{grid-column:2;grid-row:1;min-height:54px;padding:0 18px}
  .dsa-decision-panel{grid-column:2;grid-row:2;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px 14px;margin:10px 18px 0;padding:11px 12px;border:1px solid color-mix(in srgb,var(--dsa-accent) 24%,transparent);border-radius:10px;background:color-mix(in srgb,var(--dsa-accent) 7%,var(--dsa-card));overflow:visible}
  .dsa-decision-head,.dsa-decision-detail-link{display:none}
  .dsa-decision-copy{min-width:0}
  .dsa-decision-status{font-size:11px;line-height:16px}
  .dsa-decision-question{margin-top:3px;font-size:13px;line-height:19px}
  .dsa-decision-next{margin-top:3px;color:var(--dsa-muted);font-size:11px;line-height:17px}
  .dsa-decision-panel .dsa-decision-primary{width:auto;min-width:148px;margin:0;align-self:center;padding:9px 12px}
  .dsa-decision-artifact{grid-column:1/-1;margin-top:4px;padding-top:7px}
  .dsa-decision-artifact-label{display:none}
  .dsa-decision-artifact-name{margin-top:0;font-size:11px;line-height:16px}
  .dsa-decision-artifact-summary{font-size:10px;line-height:15px}
  .dsa-scroll{grid-column:2;grid-row:3;padding:16px 18px 8px}
  .dsa-compose-area{grid-column:2;grid-row:4;padding:8px 18px 12px}
  .dsa-composer{--dsa-side:0}
  .dsa-sidebar-top{padding:14px 16px}
  .dsa-sidebar-brand-copy,.dsa-sidebar-current-label,.dsa-sidebar-more-label{display:none}
  .dsa-sidebar-current,.dsa-sidebar-more{justify-content:center;width:44px;margin-inline:8px;padding:0}
  .dsa-root .dsa-body[data-rail=open] .dsa-workbench{width:clamp(300px,32%,420px)}
}
@container dsa-shell (max-width:560px){
  .dsa-body,.dsa-body[data-rail=closed],.dsa-body[data-rail=open]{grid-template-columns:minmax(0,1fr);grid-template-rows:50px auto minmax(0,1fr) auto}
  .dsa-sidebar{display:none}
  .dsa-main-head{grid-column:1;grid-row:1;padding:0 12px}
  .dsa-task-title{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;font-size:13px;line-height:19px}
  .dsa-decision-panel{grid-column:1;grid-row:2;grid-template-columns:minmax(0,1fr);gap:8px;margin:10px 12px 0;padding:10px 11px}
  .dsa-decision-panel .dsa-decision-primary{width:100%}
  .dsa-decision-artifact{grid-column:auto}
  .dsa-scroll{grid-column:1;grid-row:3;padding:14px 12px 7px}
  .dsa-compose-area{grid-column:1;grid-row:4;padding:7px 12px 11px}
  .dsa-root .dsa-body[data-rail=open] .dsa-workbench{width:100%}
}

/* Low-attention conversation home. Host tokens remain authoritative; the
   literal values are only fallbacks for standalone plugin previews. */
.dsa-root{
  --dsa-bg:var(--dsw-alias-bg-base,#151517);--dsa-sidebar:var(--dsw-alias-bg-elevated,#1B1B1C);
  --dsa-input:var(--dsw-specific-input-major,#2C2C2E);--dsa-card:var(--dsw-alias-card-fill,#212123);
  --dsa-hover:var(--dsw-alias-interactive-bg-hover,#2C2C2E);--dsa-border:var(--dsw-alias-border-l2,rgba(255,255,255,.12));
  --dsa-border-soft:var(--dsw-alias-border-l3,rgba(255,255,255,.08));--dsa-text:var(--dsw-alias-label-primary,#F9FAFB);
  --dsa-secondary:var(--dsw-alias-label-secondary,#CFD3D6);--dsa-muted:var(--dsw-alias-label-tertiary,#ADB2B8);
  --dsa-accent:var(--dsw-alias-state-business-primary,#7AAAFF);--dsa-primary:var(--dsw-alias-label-primary,#F9FAFB);
  --dsa-primary-text:var(--dsw-alias-bg-base,#0F1115);--dsa-radius:var(--dsw-radius-lg,14px);
  display:grid;grid-template-rows:minmax(0,1fr);min-width:0;min-height:0;overflow:hidden;
  background:var(--dsa-bg);color:var(--dsa-text);font-size:13px;line-height:20px;
}
.dsa-root button,.dsa-root input,.dsa-root textarea{font-family:inherit}
.dsa-header{grid-row:1;grid-column:1;display:flex;align-items:center;justify-content:flex-start;gap:9px;flex:none;min-height:48px;height:48px;padding:0 10px;border-bottom:1px solid var(--dsa-border-soft);background:var(--dsa-bg)}
.dsa-header-actions{gap:4px}
.dsa-header-action{width:32px;height:32px;border-radius:var(--dsw-radius-sm,6px);color:var(--dsa-muted)}
.dsa-header-action:hover,.dsa-header-action[aria-expanded=true]{background:var(--dsa-hover);color:var(--dsa-text)}
.dsa-body,.dsa-body[data-rail=closed],.dsa-body[data-rail=open]{
  grid-row:1;grid-column:1;display:grid;grid-template-columns:minmax(0,1fr);
  grid-template-rows:minmax(0,1fr);min-width:0;min-height:0;overflow:hidden;background:var(--dsa-bg);
}
.dsa-body[data-rail=open]{grid-template-columns:minmax(0,1fr) 420px}
.dsa-sidebar{grid-column:1;grid-row:1;display:flex;flex-direction:column;min-width:0;min-height:0;padding:14px 10px;border-right:1px solid var(--dsa-border-soft);background:var(--dsa-sidebar);overflow:hidden}
.dsa-sidebar-entry{display:flex;align-items:center;gap:10px;width:100%;min-width:0;min-height:42px;padding:8px 10px;border:1px solid var(--dsa-border-soft);border-radius:var(--dsw-radius-md,10px);background:var(--dsa-card);color:var(--dsa-text);font:inherit;font-size:13px;font-weight:500;text-align:left;cursor:pointer}
.dsa-sidebar-entry:hover{background:var(--dsa-hover)}
.dsa-sidebar-entry span:last-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsa-brandmark{display:grid;place-items:center;width:28px;height:28px;flex:none;border-radius:8px;background:var(--dsa-primary);color:var(--dsa-primary-text);font-size:10px;font-weight:800;letter-spacing:-.04em}
.dsa-main{grid-column:1;grid-row:1;display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;background:var(--dsa-bg)}
.dsa-main-head{display:flex;align-items:center;gap:9px;flex:none;min-height:54px;padding:0 18px;border-bottom:1px solid var(--dsa-border-soft);background:var(--dsa-bg)}
.dsa-main-head .dsa-brandmark{width:24px;height:24px;border-radius:7px;font-size:9px}
.dsa-task-title{min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsa-text);font-size:14px;line-height:20px;font-weight:600}
.dsa-main-head-actions{display:flex;align-items:center;gap:4px;min-width:0;margin-left:auto}
.dsa-chat-home{width:min(100%,760px);margin:0 auto;padding:clamp(22px,4vh,42px) 0 18px}
.dsa-home-greeting{display:grid;justify-items:center;margin:0 0 24px}
.dsa-home-greeting h1{margin:0;color:var(--dsa-text);font-size:24px;line-height:32px;font-weight:500;letter-spacing:-.02em}
.dsa-home-mark{display:block;width:96px;height:96px;border-radius:24px;object-fit:cover}
.dsa-home-hint{margin-top:12px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;text-align:center}
.dsa-home-actions{display:flex;align-items:center;gap:10px;margin-top:2px}
.dsa-home-example{min-height:32px;padding:4px 14px;border:.5px solid var(--dsw-alias-border-l2,transparent);border-radius:999px;background:var(--dsw-alias-card-fill);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;cursor:pointer;transition:background-color 100ms ease}
.dsa-home-example:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-card-fill))}
.dsa-home-example:disabled{color:var(--dsw-alias-label-tertiary);cursor:default}
.dsa-home-example-note{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.dsa-home-greeting p{margin:7px 0 0;color:var(--dsa-muted);font-size:13px;line-height:21px}
.dsa-session-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dsa-session-card{display:flex;align-items:flex-start;gap:11px;width:100%;min-width:0;padding:14px;border:1px solid var(--dsa-border);border-radius:var(--dsa-radius);background:var(--dsa-card);color:var(--dsa-text);font:inherit;text-align:left;cursor:pointer}
.dsa-session-card:hover{background:var(--dsa-hover)}
.dsa-session-card[data-current=true]{border-color:var(--dsa-accent)}
.dsa-session-card:focus-visible,.dsa-recent-item:focus-visible,.dsa-artifact-item:focus-visible,.dsa-open-session:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsa-accent);outline-offset:2px}
.dsa-session-card-icon{display:grid;place-items:center;width:32px;height:32px;flex:none;border-radius:9px;background:var(--dsa-hover);color:var(--dsa-secondary)}
.dsa-session-card-copy{display:grid;gap:5px;min-width:0;flex:1}
.dsa-session-card-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:20px;font-weight:500}
.dsa-session-card-preview{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;color:var(--dsa-muted);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.dsa-session-card > .dsa-glyph{align-self:center;color:var(--dsa-muted)}
.dsa-scroll{flex:1;min-width:0;min-height:0;overflow:auto;padding:24px 26px 10px;background:var(--dsa-bg);scrollbar-width:thin;scrollbar-color:var(--dsa-hover) transparent}
.dsa-flow{width:100%;margin:0 auto;padding:0}
.dsa-msg{min-width:0;padding:0;margin-bottom:22px}
.dsa-msg[data-message-role=user]{display:flex;flex-direction:column;align-items:flex-end}
.dsa-user{width:100%;min-width:0;margin:0}
.dsa-assistant{min-width:0;margin:0;color:var(--dsw-alias-label-primary);font-size:14px;line-height:24px}
.dsa-compose-area{flex:none;min-width:0;box-sizing:border-box;padding:8px 22px 16px;background:var(--dsa-bg)}
.dsa-send-recovery{display:flex;align-items:center;gap:8px;box-sizing:border-box;width:100%;margin:0 auto 8px;padding:8px 10px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#F25A5A) 32%,transparent);border-radius:var(--dsw-radius-md,10px);background:var(--dsw-alias-state-error-tertiary,var(--dsa-card));color:var(--dsa-text)}
.dsa-send-recovery-dot{width:6px;height:6px;flex:none;border-radius:50%;background:var(--dsw-alias-state-error-primary,#F25A5A)}
.dsa-send-recovery-copy{display:grid;gap:2px;min-width:0;flex:1;font-size:12px;line-height:18px;overflow-wrap:anywhere}
.dsa-send-recovery-copy span{color:var(--dsa-muted);font-size:11px;line-height:17px}
.dsa-send-recovery .dsa-linkbtn{flex:none;min-height:28px}
.dsa-composer{width:100%;margin:0 auto;padding:4px 0 6px;background:transparent}
.dsa-card{width:100%;max-width:none;padding:10px 10px 8px;border:1px solid var(--dsa-border);border-radius:16px;background:var(--dsa-input);box-shadow:var(--dsw-elevation-soft,0 4px 16px rgba(0,0,0,.16))}
.dsa-card:focus-within{border-color:var(--dsa-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsa-accent) 14%,transparent)}
.dsa-input{min-height:42px;max-height:180px;padding:3px 7px 4px;color:var(--dsa-text);font-size:13px;line-height:21px}
.dsa-input::placeholder{color:var(--dsa-muted)}
.dsa-row{padding:0 2px}
.dsa-add{width:28px;height:28px;border:1px solid var(--dsa-border);border-radius:50%;background:transparent;color:var(--dsa-muted)}
.dsa-add:hover:not(:disabled){background:var(--dsa-hover);color:var(--dsa-text)}
.dsa-composer-hint{padding:5px 3px 0;color:var(--dsa-muted);font-size:10px;text-align:right}
.dsa-side-rail{grid-column:2;grid-row:1;display:flex;justify-content:center;min-width:0;min-height:0;padding-top:12px;border-left:1px solid var(--dsa-border-soft);background:var(--dsa-sidebar)}
.dsa-rail-toggle{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;width:36px;min-height:50px;padding:5px 2px;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsa-muted);font:inherit;font-size:10px;line-height:14px;cursor:pointer}
.dsa-rail-toggle:hover{background:var(--dsa-hover);color:var(--dsa-text)}
.dsa-workbench{grid-column:2;grid-row:1;display:flex;flex-direction:column;min-width:0;min-height:0;border-left:1px solid var(--dsa-border-soft);background:var(--dsa-sidebar);overflow:hidden}
.dsa-side-head{display:flex;align-items:center;gap:4px;flex:none;min-height:64px;padding:0 52px 0 10px;border-bottom:1px solid var(--dsa-border-soft)}
.dsa-side-head h2{flex:1;min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsa-text);font-size:13px;line-height:20px;font-weight:600}
.dsa-side-head .dsa-iconbtn{margin-left:0}
.dsa-side-head [data-rail-search=true]{width:32px;height:32px}
.dsa-side-head-search{display:flex;align-items:center;gap:6px;flex:1;min-width:0;height:32px;padding:0 5px 0 10px;border:1px solid var(--dsa-border);border-radius:999px;background:var(--dsa-input);color:var(--dsa-muted)}
.dsa-side-head-search .dsa-rail-search-input{flex:1;min-width:0;padding:0;border:0;background:transparent;color:var(--dsa-text);font:inherit;font-size:13px;line-height:20px;outline:none}
.dsa-side-head-search .dsa-rail-search-input::placeholder{color:var(--dsa-muted)}
.dsa-side-head-search .dsa-iconbtn{width:24px;height:24px;margin:0}
.dsa-side-body{flex:1;min-width:0;min-height:0;overflow:auto;padding:12px;scrollbar-width:thin;scrollbar-color:var(--dsa-hover) transparent}
.dsa-side-section + .dsa-side-section{margin-top:18px;padding-top:16px;border-top:1px solid var(--dsa-border-soft)}
.dsa-side-section h3{margin:0 4px 6px;color:var(--dsa-muted);font-size:13px;line-height:20px;font-weight:500}
.dsa-recent-list,.dsa-artifact-list{display:grid;gap:2px;min-width:0}
.dsa-recent-item{display:grid;grid-template-columns:10px minmax(0,1fr) 5px;align-items:center;gap:8px;width:100%;min-width:0;min-height:48px;padding:8px 4px;border:0;border-radius:var(--dsw-radius-md,10px);background:transparent;color:var(--dsa-text);font:inherit;text-align:left;cursor:pointer}
.dsa-recent-item:hover,.dsa-artifact-item:hover{background:var(--dsa-hover)}
.dsa-recent-item[data-current=true],.dsa-artifact-item[data-current=true]{background:var(--dsa-hover)}
.dsa-recent-item[data-current=true] .dsa-recent-title,.dsa-artifact-item[data-current=true] .dsa-artifact-name{color:var(--dsa-accent)}
.dsa-recent-item:disabled,.dsa-artifact-item:disabled{opacity:.5;cursor:default}
.dsa-recent-status{display:grid;place-items:center;width:10px;height:10px;color:var(--dsw-alias-state-business-primary)}
.dsa-status-dot{width:7px;height:7px;border-radius:50%;background:currentColor}
.dsa-status-dot[data-status=completed],.dsa-status-dot[data-status=partial]{background:var(--dsw-alias-state-success-primary)}
.dsa-status-dot[data-status=failed],.dsa-status-dot[data-status=cancelled],.dsa-status-dot[data-status=stopped]{background:var(--dsw-alias-state-error-primary)}
.dsa-status-dot[data-status=needs-decision]{background:var(--dsw-alias-state-warn-primary)}
.dsa-recent-title{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:20px}
.dsa-recent-tail{width:4px;height:4px;justify-self:end;border-radius:50%;background:var(--dsw-alias-label-tertiary)}
.dsa-artifact-item{display:grid;grid-template-columns:18px minmax(0,1fr);align-items:center;gap:8px;width:100%;min-width:0;min-height:42px;padding:7px 4px;border:0;border-radius:var(--dsw-radius-md,10px);background:transparent;color:var(--dsa-text);font:inherit;text-align:left;cursor:pointer}
.dsa-artifact-file-icon{display:grid;place-items:center;width:18px;height:18px;color:var(--dsw-alias-label-secondary)}
.dsa-artifact-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:20px}
.dsa-rail-expand{justify-self:center;min-height:32px;margin-top:8px;padding:4px 12px;border:0;border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;cursor:pointer}
.dsa-rail-expand:hover{background:var(--dsa-hover)}
.dsa-session-preview{display:flex;flex-direction:column;min-width:0;min-height:0;height:100%}
.dsa-preview-messages{flex:1;min-width:0;min-height:0;overflow:auto;padding:18px 14px;scrollbar-width:thin;scrollbar-color:var(--dsa-hover) transparent}
.dsa-preview-messages .dsa-flow{width:100%;padding:0}
.dsa-preview-messages .dsa-msg{margin-bottom:20px}
.dsa-preview-messages .dsa-user{max-width:100%;align-self:flex-end}
.dsa-preview-messages .dsa-user > :not(.dsa-read-receipt){text-align:left}
.dsa-preview-messages .dsa-bubble{padding:12px 16px;font-size:14px;line-height:24px}
.dsa-preview-messages .dsa-assistant{font-size:14px;line-height:24px}
.dsa-preview-messages .dsa-assistant-bubble{padding:0;border:0;border-radius:0;background:transparent;font-size:14px;line-height:24px}
.dsa-preview-footer{flex:none;padding:12px clamp(12px,14.3cqi,60px);border-top:1px solid var(--dsa-border-soft)}
.dsa-open-session{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:44px;padding:9px 12px;border:0;border-radius:999px;background:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary-inverse);font:inherit;font-size:14px;font-weight:500;cursor:pointer}
.dsa-open-session:hover{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 88%,var(--dsw-alias-bg-base))}
.dsa-inspector-drawer{position:absolute;inset:0 0 0 auto;z-index:30;display:flex;flex-direction:column;width:min(360px,100%);border-left:1px solid var(--dsa-border);background:var(--dsa-sidebar);box-shadow:var(--dsw-elevation-panel,-16px 0 50px rgba(0,0,0,.3))}
.dsa-inspector-drawer-head{display:flex;align-items:center;gap:8px;flex:none;min-height:54px;padding:0 14px;border-bottom:1px solid var(--dsa-border-soft)}
.dsa-inspector-drawer-head h2{margin:0;font-size:14px;line-height:20px}
.dsa-inspector-drawer-head .dsa-iconbtn{margin-left:auto}
.dsa-inspector-drawer-body{flex:1;min-height:0;overflow:auto;padding:16px}
.dsa-inspector-scrim{position:absolute;inset:0;z-index:29;border:0;background:rgba(0,0,0,.46);cursor:pointer}
.dsa-root .dsa-sidebar{position:relative;transform:none;box-shadow:none}
.dsa-root .dsa-main{justify-content:flex-start}
.dsa-root .dsa-body[data-rail=open] .dsa-workbench{position:relative;inset:auto;width:auto;z-index:auto;box-shadow:none}
.dsa-rail-scrim{display:none}
@container dsa-shell (max-width:960px){
  .dsa-body,.dsa-body[data-rail=closed]{grid-template-columns:minmax(0,1fr)}
  .dsa-body[data-rail=open]{grid-template-columns:minmax(0,1fr) 240px}
  .dsa-sidebar{padding:14px 7px}
  .dsa-sidebar-entry{justify-content:center;min-height:42px;padding:8px 0}
  .dsa-sidebar-entry span:last-child{display:none}
  .dsa-main-head{padding:0 14px}
  .dsa-scroll{padding:20px 18px 8px}
  .dsa-compose-area{padding:8px 16px 14px}
  .dsa-session-grid{grid-template-columns:minmax(0,1fr)}
  .dsa-body[data-rail=open] .dsa-workbench{grid-column:2}
  .dsa-side-rail{grid-column:2}
}
@container dsa-shell (max-width:560px){
  .dsa-root{grid-template-rows:minmax(0,1fr)}
  .dsa-body,.dsa-body[data-rail=closed]{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)}
  .dsa-body[data-rail=open]{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) minmax(220px,38%)}
  .dsa-sidebar,.dsa-side-rail{display:none}
  .dsa-main{display:flex;grid-column:1;grid-row:1}
  .dsa-main-head{min-height:50px;padding:0 12px}
  .dsa-task-title{font-size:13px;line-height:19px}
  .dsa-scroll{padding:18px 12px 7px}
  .dsa-chat-home{padding-top:16px}
  .dsa-home-greeting{margin-bottom:18px}
  .dsa-home-greeting h1{font-size:21px;line-height:28px}
  .dsa-session-grid{grid-template-columns:minmax(0,1fr)}
  .dsa-session-card{padding:12px}
  .dsa-compose-area{padding:6px 12px 11px}
  .dsa-composer-hint{display:none}
  .dsa-body[data-rail=open] .dsa-workbench{grid-column:1;grid-row:2;width:100%;border-left:0;border-top:1px solid var(--dsa-border)}
  .dsa-root .dsa-body[data-rail=open] .dsa-workbench{position:relative;inset:auto;width:100%;z-index:auto;box-shadow:none}
  .dsa-side-head{min-height:48px}
  .dsa-side-body{padding:12px}
  .dsa-preview-messages{padding:14px 12px}
  .dsa-preview-footer{padding:10px 12px}
  .dsa-inspector-drawer{width:100%}
}

/* Final visual layer: wide-column geometry, with Host tokens only. */
.dsa-root{--dsa-bg:var(--dsw-alias-bg-base);--dsa-sidebar:var(--dsw-alias-bg-base);--dsa-card:var(--dsw-alias-card-fill);--dsa-input:var(--dsw-specific-input-major);--dsa-border:var(--dsw-alias-border-l2);--dsa-border-soft:var(--dsw-alias-border-l2);--dsa-text:var(--dsw-alias-label-primary);--dsa-secondary:var(--dsw-alias-label-secondary);--dsa-muted:var(--dsw-alias-label-tertiary);background:var(--dsa-bg)}
.dsa-main{--dsa-chat-bg:var(--dsw-alias-bg-base);--dsa-chat-surface:var(--dsw-specific-input-major);--dsa-chat-bubble:var(--dsw-specific-input-major);--dsa-chat-card:var(--dsw-alias-card-fill);--dsa-chat-text:var(--dsw-alias-label-primary);container:dsa-main / inline-size;justify-content:flex-start;overflow:hidden;background:var(--dsa-chat-bg);color:var(--dsa-chat-text)}
.dsa-sidebar,.dsa-side-rail,.dsa-workbench{border-color:var(--dsa-border);background:var(--dsa-bg)}
/* DSH 的右侧栏入口：面板右上角的 28px 按钮，图标是左栏面板图标水平镜像。 */
.dsa-root > .dsa-header{display:flex;align-items:center;justify-content:flex-start;flex:none;min-height:56px;padding:0 24px;border-bottom:0;background:var(--dsa-chat-bg);color:var(--dsa-chat-text);pointer-events:none}
.dsa-root > .dsa-header .dsa-title{pointer-events:none}
/* 右侧栏是整面板高的浮层，和 44px 顶栏占用同一段高度；顶栏本身必须让位给指针事件，
   只保留自己的按钮可点，否则右栏头部的搜索按钮会被这条空带子吞掉。 */
.dsa-root > .dsa-header > *{pointer-events:auto}
.dsa-root .dsa-header-actions{display:flex;align-items:center;justify-content:flex-end;margin-left:auto}
.dsa-root .dsa-header-action{flex:none;width:28px;height:28px;padding:0;border:0;border-radius:var(--dsw-radius-sm,6px);background:none;color:var(--dsw-alias-label-secondary)}
.dsa-root .dsa-header-action svg{width:15px;height:15px}
.dsa-root .dsa-panel-glyph{display:inline-flex;transform:scaleX(-1)}
.dsa-root .dsa-header-action:hover,.dsa-root .dsa-header-action[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsa-settings-action{width:auto;min-width:0;padding:0 9px;font-size:12px;line-height:18px;white-space:nowrap}
/* 右栏打开时，右栏头部和顶栏共用这一行：只留右栏开关，避免两个入口并排挤在一起。 */
.dsa-root:has(.dsa-body[data-rail=open]) .dsa-settings-action{visibility:hidden}
.dsa-main:has(.dsa-scheduler-settings){position:relative}
.dsa-main:has(.dsa-scheduler-settings)>:not(.dsa-scheduler-settings){visibility:hidden}
.dsa-scheduler-settings{position:absolute;z-index:20;inset:0;display:flex;flex-direction:column;min-width:0;min-height:0;overflow:auto;padding:clamp(18px,4vw,48px);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}
.dsa-scheduler-head{display:flex;align-items:center;gap:12px;max-width:920px;width:100%;margin:0 auto 8px}
.dsa-scheduler-head h1{flex:1;min-width:0;margin:0;font-size:19px;line-height:28px;font-weight:550}
.dsa-scheduler-intro{max-width:920px;width:100%;margin:0 auto 20px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}
.dsa-scheduler-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;max-width:920px;width:100%;margin:0 auto}
.dsa-scheduler-card{display:grid;gap:8px;min-width:0;padding:14px;border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-card-fill)}
.dsa-scheduler-card h2{margin:0;font-size:14px;line-height:22px;font-weight:500}
.dsa-scheduler-field{display:grid;gap:4px;min-width:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.dsa-scheduler-field input,.dsa-scheduler-field textarea{box-sizing:border-box;width:100%;min-width:0;padding:7px 9px;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:var(--dsw-specific-input-major);color:var(--dsw-alias-label-primary);font:inherit}
.dsa-scheduler-field textarea{min-height:54px;resize:vertical}
.dsa-scheduler-label{margin-bottom:4px;color:var(--dsw-alias-label-secondary);font-size:12px}
.dsa-scheduler-checks{display:flex;flex-wrap:wrap;gap:5px 10px}
.dsa-scheduler-check{display:inline-flex;align-items:center;gap:5px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
.dsa-scheduler-check input{accent-color:var(--dsw-alias-state-business-primary)}
.dsa-scheduler-note{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.dsa-scheduler-footer{display:flex;align-items:center;gap:10px;max-width:920px;width:100%;margin:16px auto 0}
.dsa-scheduler-status{flex:1;min-width:0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
@container dsa-main (max-width:620px){.dsa-scheduler-grid{grid-template-columns:minmax(0,1fr)}.dsa-scheduler-settings{padding:14px}.dsa-scheduler-intro{margin-bottom:12px}}
/* 右栏打开动画：沿用 DSH 普通会话侧栏的 rail-in（0.15s ease-in-out，淡入并左移 49px 落位）。 */
.dsa-workbench{animation:dsa-rail-in .15s var(--ds-ease-in-out,cubic-bezier(.4,0,.2,1)) backwards}
@keyframes dsa-rail-in{0%{opacity:0;transform:translate(49px)}}
@media (prefers-reduced-motion:reduce){.dsa-workbench{animation:none}}
.dsa-main .dsa-scroll{padding:64px 0 22px;background:var(--dsa-chat-bg);scrollbar-color:var(--dsa-border) transparent;scrollbar-gutter:auto}
/* 顶栏浮在对话之上：最上面一条用同色渐隐收口，滚动时正文淡出，不会撞到标题。 */
.dsa-main::before{content:'';position:absolute;top:0;left:0;right:0;z-index:5;height:58px;background:linear-gradient(to bottom,var(--dsa-chat-bg) 66%,transparent);pointer-events:none}
.dsa-main .dsa-flow{width:min(760px,calc(100% - 32px));margin:0 auto;padding:0;background:var(--dsa-chat-bg)}
.dsa-main .dsa-msg{margin-bottom:18px}
.dsa-main .dsa-msg[data-message-role=assistant]{display:flex;flex-direction:column}
.dsa-main .dsa-msg[data-message-role=user]{display:flex;justify-content:flex-end;margin-top:28px;margin-bottom:10px}
.dsa-main .dsa-msg[data-message-role=user]:first-child{margin-top:0}
.dsa-main .dsa-user{width:fit-content;max-width:78%;margin:0;gap:5px}
/* 统一气泡外形：与 DSH 普通会话默认气泡一致，四周同半径、10×16 内边距。
   用户消息用 DSH 品牌蓝（deepseek-500，发送按钮同色），配白字；
   --dsw-specific-bubble 在深色主题下是 #2c2c2e 的近灰色，所以这里不跟主题走。 */
.dsa-main .dsa-user > :not(.dsa-read-receipt):not(.dsa-send-failure){width:auto;max-width:100%;align-self:flex-end;padding:10px 16px;border:0;border-radius:var(--dsw-radius-xl);background:var(--dsw-static-deepseek-500,var(--dsw-alias-interactive-bg-hover-solid,var(--dsa-chat-surface)));color:var(--dsw-static-neutral-bluish-00,#fff);font-size:var(--dsh-content-font-size,14px);line-height:calc(22px + var(--dsh-content-font-delta,0px));font-weight:400;text-align:left;white-space:pre-wrap;overflow-wrap:anywhere;box-shadow:none}
.dsa-main .dsa-user > .dsa-prompt{width:auto;max-width:100%;padding:0;border-radius:0;background:transparent;box-shadow:none}
.dsa-main .dsa-prompt .dsa-prompt-text{width:auto;max-width:100%;padding:10px 16px;border-radius:var(--dsw-radius-xl);background:var(--dsw-static-deepseek-500);color:var(--dsw-static-neutral-bluish-00,#fff);font-size:14px;line-height:24px}
.dsa-prompt-text[data-expanded=false]{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.dsa-main .dsa-prompt-toggle{align-self:flex-end;min-height:28px;padding:4px 2px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.dsa-main .dsa-prompt-toggle:hover{color:var(--dsw-alias-label-primary)}
.dsa-main .dsa-prompt-toggle:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary);outline-offset:2px}
.dsa-main .dsa-read-receipt{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.dsa-main .dsa-assistant{width:100%;max-width:100%;margin:0;gap:10px;color:var(--dsa-chat-text);font-size:14px;line-height:24px}
.dsa-main .dsa-assistant-bubble{box-sizing:border-box;width:fit-content;max-width:100%;padding:10px 16px;border:0;border-radius:var(--dsw-radius-xl);background:var(--dsa-chat-card);color:var(--dsa-chat-text);font-size:var(--dsh-content-font-size,14px);line-height:calc(22px + var(--dsh-content-font-delta,0px));overflow-wrap:anywhere;box-shadow:none}
/* 右栏会话预览沿用同一个气泡外形。 */
.dsa-preview-messages .dsa-bubble,.dsa-preview-messages .dsa-assistant-bubble{padding:10px 16px;border-radius:var(--dsw-radius-xl)}
.dsa-flow-notice{display:grid;gap:8px;margin:4px 0 14px;position:sticky;bottom:8px;z-index:2;padding:6px 0;border:0;border-radius:0;background:color-mix(in srgb,var(--dsa-chat-bg) 86%,transparent);box-shadow:none;backdrop-filter:blur(10px)}
.dsa-flow-notice-head{padding:0 2px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;font-weight:500;letter-spacing:.03em}
.dsa-flow-card{display:grid;gap:6px;box-sizing:border-box;width:100%;min-width:0;padding:8px 0;border:0;border-radius:0;background:transparent;color:var(--dsa-chat-text)}
.dsa-flow-card-head{display:flex;align-items:center;gap:8px;min-width:0}
.dsa-flow-card-head strong{display:-webkit-box;flex:1;min-width:0;font-size:12.5px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.dsa-flow-card-state{flex:none;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:15px}
.dsa-flow-checklist{display:grid;gap:6px;margin:0;padding:0;list-style:none}
.dsa-flow-checklist li{display:grid;grid-template-columns:8px minmax(0,1fr);gap:8px;align-items:start;color:var(--dsa-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.dsa-flow-checklist li::before{content:'';width:6px;height:6px;margin-top:6px;border-radius:50%;background:var(--dsw-alias-label-caption)}
.dsa-flow-checklist li[data-status=completed]::before{background:var(--dsw-alias-state-success-primary)}
.dsa-flow-checklist li[data-status=running]::before{background:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,transparent)}
.dsa-flow-checklist li[data-status=failed]::before{background:var(--dsw-alias-state-error-primary)}
.dsa-flow-card-actions{display:flex;flex-wrap:wrap;align-items:center;gap:2px 12px}
.dsa-flow-card-actions .dsa-linkbtn{padding-inline:0}
.dsa-flow-card-actions .dsa-danger{color:var(--dsw-alias-state-error-primary)}
.dsa-title{flex:1;min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-size:20px;line-height:28px;font-weight:500;letter-spacing:0}
.dsa-pending{display:grid;gap:12px;box-sizing:border-box;width:100%;min-width:0;margin:6px 0 16px;padding:12px 16px;border:0;border-radius:var(--dsw-radius-xl);background:var(--dsa-chat-card);color:var(--dsa-chat-text)}
.dsa-pending-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.dsa-pending-collapse{padding:0;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;cursor:pointer}
.dsa-pending-collapse:hover{color:var(--dsw-alias-label-secondary)}
/* 收起态：一行高，只有数量和一个展开入口，不再长期占住对话底部。 */
.dsa-pending-bar{display:flex;align-items:center;gap:8px;box-sizing:border-box;width:100%;height:38px;margin:4px 0 12px;padding:0 14px;border:0;border-radius:var(--dsw-radius-xl);background:var(--dsa-chat-card);color:var(--dsa-chat-text);font-size:13px;line-height:18px;text-align:left;cursor:pointer}
.dsa-pending-bar:hover{background:var(--dsw-alias-interactive-bg-hover-solid,var(--dsa-chat-card))}
.dsa-pending-dot{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-warn-primary,var(--dsw-alias-label-secondary))}
.dsa-pending-bar-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsa-pending-bar-hint{flex:none;color:var(--dsw-alias-label-tertiary)}
.dsa-pending-title{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
/* 待决定/待批准合成一块：一条提示、细线分隔，不再每人一个胖气泡。 */
.dsa-pending-item{display:grid;gap:6px;min-width:0;padding:0;border-radius:0;background:transparent}
.dsa-pending-item + .dsa-pending-item{padding-top:12px;border-top:1px solid var(--dsw-alias-border-l3)}
.dsa-pending-text{min-width:0;color:var(--dsa-chat-text);font-size:var(--dsh-content-font-size,14px);line-height:calc(22px + var(--dsh-content-font-delta,0px))}
.dsa-pending-actions{display:flex;flex-wrap:wrap;gap:2px 12px;align-items:center;margin-left:-6px}
.dsa-pending-actions .dsa-linkbtn{font-size:13px}
.dsa-pending-actions .dsa-linkbtn:first-child{font-weight:500}
.dsa-attention-compact{gap:5px;padding:0;border:0;background:transparent}
.dsa-attention-compact .dsa-attention-card{padding:0}
.dsa-attention-compact .dsa-answer-row{margin-top:2px}
.dsa-artifact-message{box-sizing:border-box;width:100%;max-width:100%;overflow:hidden;border:0;border-radius:0;background:transparent;color:var(--dsa-chat-text)}
.dsa-artifact-message-head{display:flex;align-items:center;gap:8px;min-height:0;padding:2px 0 8px;border-bottom:0;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:18px;font-weight:500}
.dsa-artifact-message-head svg{flex:none;color:var(--dsw-alias-label-tertiary)}
.dsa-artifact-message-head span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsa-artifact-message-body{max-height:min(42vh,420px);overflow:auto;padding:0;font-size:14px;line-height:24px;overscroll-behavior:contain}
.dsa-main .dsa-md-content{gap:8px}
.dsa-main .dsa-md-paragraph{line-height:24px}
.dsa-main .dsa-md-heading{margin-top:6px;color:var(--dsw-alias-label-primary);font-size:15px;line-height:23px;font-weight:600}
.dsa-main .dsa-md-list{gap:4px;padding-left:22px}
.dsa-main .dsa-md-inline-code{padding:2px 5px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);font-size:12px}
.dsa-main .dsa-md-code-block{overflow:hidden;border:1px solid var(--dsa-border);border-radius:12px;background:var(--dsa-chat-card)}
.dsa-main .dsa-md-code-block pre{padding:16px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px}
.dsa-main .dsa-time-divider{display:flex;align-items:center;justify-content:center;margin:2px 0 22px;color:var(--dsw-alias-label-caption);font-size:12px;line-height:17px}
.dsa-main .dsa-process-details{max-width:100%;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.dsa-main .dsa-process-details summary{min-height:24px;padding:0;border:0;border-radius:0;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;gap:6px}
.dsa-main .dsa-process-details summary::before{width:5px;height:5px;background:var(--dsw-alias-label-caption)}
.dsa-main .dsa-process-body{margin-top:6px;padding:2px 0 2px 12px;border:0;border-left:1px solid var(--dsw-alias-border-l3);border-radius:0;background:transparent;gap:2px}
.dsa-main .dsa-proc-body{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dsa-main .dsa-reply{color:var(--dsw-alias-label-tertiary);font-size:11px}
.dsa-main .dsa-compose-area{padding:10px 0 24px;background:var(--dsa-chat-bg)}
.dsa-main .dsa-composer{position:relative;box-sizing:border-box;left:0;width:min(100%,var(--dsh-composer-card-max-width,902px));margin:0 auto;padding:0 var(--dsh-composer-side-clearance,24px) 4px;background:transparent}
.dsa-main .dsa-composer-hint{width:100%;max-width:var(--dsh-composer-card-max-width,902px);margin:0 auto 6px;padding:0 4px 6px;border-radius:0;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.dsa-main .dsa-composer-scroll{max-height:var(--dsh-composer-text-max-height,336px);margin-right:4px;overflow-y:auto;overscroll-behavior:contain}
.dsa-main .dsa-composer-grow{position:relative}
.dsa-main .dsa-composer .dsa-card{position:relative;box-sizing:border-box;display:flex;flex-direction:column;width:100%;max-width:none;min-height:0;gap:12px;padding:8px 0 0;border:0;border-radius:14px;background:var(--dsw-specific-input-major);box-shadow:none;font-size:var(--dsh-content-font-size,14px);line-height:calc(24px + var(--dsh-content-font-delta,0px))}
.dsa-main .dsa-composer .dsa-card:focus-within{border:0;box-shadow:none;outline:0}
.dsa-main .dsa-composer .dsa-input{box-sizing:border-box;width:100%;min-height:36px;max-height:none;padding:4px 8px 0 14px;border:0;outline:0;background:transparent;color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family);font-size:inherit;line-height:inherit;white-space:pre-wrap;overflow-wrap:anywhere;overflow-y:auto;resize:none;caret-color:var(--dsw-alias-state-business-primary)}
.dsa-main .dsa-composer .dsa-input::placeholder{color:var(--dsw-alias-label-caption)}
.dsa-main .dsa-composer .dsa-row{position:static;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;min-width:0;padding:2px 8px 6px;pointer-events:auto;container-type:inline-size}
.dsa-main .dsa-composer .dsa-compose-tools{position:static;display:flex;align-items:center;gap:12px;min-width:0;pointer-events:auto}
.dsa-main .dsa-composer .dsa-compose-tools .dsa-project-chip{display:none}
.dsa-main .dsa-composer .dsa-trailing{display:flex;align-items:center;gap:12px;min-width:0;margin-left:auto;pointer-events:auto}
.dsa-main .dsa-composer .dsa-add{display:grid;place-items:center;flex:none;width:28px;height:28px;border:0;border-radius:999px;background:var(--dsw-specific-selector);color:var(--dsw-alias-label-primary);cursor:pointer}
.dsa-main .dsa-composer .dsa-add:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-solid);color:var(--dsw-alias-label-primary)}
.dsa-main .dsa-composer .dsa-add svg{width:14px;height:14px}
.dsa-main .dsa-composer .dsa-send{display:grid;place-items:center;flex:none;width:34px;height:34px;border:0;border-radius:999px;background:var(--dsw-alias-button-info-fill);color:var(--dsw-alias-label-on-color);transform:translateY(-2px);transition:background-color 100ms ease;cursor:pointer}
.dsa-main .dsa-composer .dsa-send:hover:not(:disabled){background:var(--dsw-alias-button-info-hover)}
.dsa-main .dsa-composer .dsa-send:disabled{opacity:.4;cursor:default}
.dsa-main .dsa-composer .dsa-send[data-sending=true]:disabled{opacity:1;cursor:progress}
.dsa-main .dsa-composer .dsa-send svg{width:16px;height:16px}
@container (max-width:560px){.dsa-main .dsa-composer .dsa-compose-tools,.dsa-main .dsa-composer .dsa-trailing{gap:8px}}
.dsa-main .dsa-project-chip{min-height:30px;border-color:var(--dsa-border);background:var(--dsa-chat-card);color:var(--dsw-alias-label-secondary);font-size:11px}
.dsa-main .dsa-chat-home{position:relative;left:0;display:flex;flex-direction:column;align-items:center;justify-content:center;flex:1;width:min(760px,calc(100% - 32px));min-height:0;margin:0 auto;padding:0 0 8vh;background:var(--dsa-chat-bg)}
.dsa-main .dsa-home-greeting{margin:0}
.dsa-main .dsa-home-mark{width:64px;height:64px;border-radius:16px}
.dsa-main .dsa-home-hint{max-width:26em;margin-top:16px;color:var(--dsw-alias-label-secondary);font-size:15px;line-height:24px;text-align:center}
.dsa-main .dsa-home-actions{flex-direction:column;gap:8px;margin-top:20px}
.dsa-main .dsa-home-greeting h1{color:var(--dsw-alias-label-primary);font-size:22px;line-height:30px;font-weight:500;letter-spacing:-.3px}
.dsa-main .dsa-home-greeting p{margin-top:8px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:19px}
.dsa-main .dsa-session-grid{gap:10px}
.dsa-main .dsa-session-card{gap:11px;padding:14px;border:1px solid var(--dsa-border);border-radius:12px;background:var(--dsa-chat-card);color:var(--dsa-chat-text)}
.dsa-main .dsa-session-card:hover{background:var(--dsw-alias-card-fill-hover,var(--dsw-alias-interactive-bg-hover))}
.dsa-main .dsa-session-card-icon{width:30px;height:30px;border-radius:8px;background:var(--dsw-alias-card-tile-fill,var(--dsw-alias-interactive-bg-hover));color:var(--dsw-alias-label-tertiary)}
.dsa-main .dsa-session-card-title{font-size:13px;line-height:20px;font-weight:500}
.dsa-main .dsa-session-card-preview{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.dsa-main .dsa-send-recovery{position:relative;left:0;gap:8px;width:min(100%,var(--dsh-composer-card-max-width,902px));margin:0 auto 8px;padding:6px 2px;border:0;border-radius:0;background:transparent;color:var(--dsw-alias-label-secondary)}
.dsa-main .dsa-send-recovery-dot{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,transparent)}
.dsa-main .dsa-send-recovery-copy{font-size:12px;line-height:18px}
.dsa-main .dsa-send-recovery-copy span{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:17px}
.dsa-main .dsa-chat-unavailable{padding:0 4px 8px;color:var(--dsw-alias-label-tertiary);font-size:12px}
.dsa-main .dsa-empty,.dsa-main .dsa-note,.dsa-main .dsa-hint{background:var(--dsa-chat-bg);color:var(--dsw-alias-label-tertiary)}
.dsa-main .dsa-empty{gap:10px;padding:24px}
.dsa-main .dsa-note{font-size:13px;line-height:20px}
.dsa-main .dsa-hint{font-size:12px;line-height:18px}
@container dsa-shell (max-width:820px){
  .dsa-main .dsa-scroll{padding:72px 0 10px}
  .dsa-main .dsa-compose-area{padding:8px 0 22px}
}
@container dsa-shell (max-width:560px){
  .dsa-body,.dsa-body[data-rail=closed]{grid-template-columns:minmax(0,1fr)}
  .dsa-body[data-rail=open] .dsa-workbench{grid-column:1;grid-row:2;width:100%;border-left:0;border-top:1px solid var(--dsa-border)}
  .dsa-root > .dsa-header{min-height:44px;padding:0 12px}
  .dsa-main .dsa-scroll{padding:60px 0 8px}
  .dsa-main .dsa-composer{left:0;width:100%}
  .dsa-main .dsa-chat-home,.dsa-main .dsa-send-recovery{left:0;width:min(760px,calc(100% - 24px))}
  .dsa-main .dsa-compose-area{padding:6px 0 22px}
  .dsa-main .dsa-chat-home{padding-top:12px}
  .dsa-main .dsa-home-greeting{margin-bottom:22px}
  .dsa-main .dsa-home-greeting h1{font-size:22px;line-height:30px}
  .dsa-main .dsa-home-greeting p{font-size:12px;line-height:20px}
  .dsa-main .dsa-session-card{padding:12px}
}

/* Quiet task and dispatch rows: grouping by spacing, not chrome. */
.dsa-main .dsa-task-receipt{width:100%;padding:0;border:0;border-radius:0;background:transparent}
.dsa-main .dsa-task-receipt-card{border:0;border-radius:0;background:transparent;overflow:visible}
.dsa-main .dsa-task-receipt-main{gap:8px;padding:6px 0;border-radius:8px}
.dsa-main .dsa-task-receipt-main:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsa-main .dsa-receipt-icon{width:22px;height:22px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary)}
.dsa-main .dsa-receipt-heading strong{font-size:12.5px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.dsa-main .dsa-receipt-badge{padding:0;border:0;border-radius:0;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:15px}
.dsa-main .dsa-receipt-text{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dsa-main .dsa-receipt-meta{gap:6px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:15px}
.dsa-main .dsa-receipt-targets{border-top:0;padding:2px 0 0}
.dsa-main .dsa-task-receipt-card:has([data-receipt=accepted]) .dsa-receipt-badge,
.dsa-main .dsa-task-receipt-card:has([data-receipt=action-required]) .dsa-receipt-badge{background:transparent}
.dsa-main .dsa-dispatch-strip{gap:10px;margin:0 0 8px;padding:0}
.dsa-main .dsa-dispatch-card{grid-template-columns:22px minmax(0,1fr) 12px;gap:8px;padding:6px 0;border:0;border-radius:8px;background:transparent}
.dsa-main .dsa-dispatch-card:hover,.dsa-main .dsa-dispatch-card[data-current=true]{background:var(--dsw-alias-interactive-bg-hover)}
.dsa-main .dsa-dispatch-orb{width:22px;height:22px;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary)}
.dsa-main .dsa-dispatch-title strong{font-size:12.5px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.dsa-main .dsa-dispatch-badge{padding:0;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:11px}
.dsa-main .dsa-dispatch-meta{font-size:11px;line-height:15px;color:var(--dsw-alias-label-tertiary)}
.dsa-main .dsa-message-status{gap:2px;margin-top:4px;font-size:11px;line-height:17px;color:var(--dsw-alias-label-tertiary)}
.dsa-main .dsa-message-status [data-kind=blockers] strong{color:var(--dsw-alias-label-secondary)}
.dsa-main .dsa-error-card{gap:6px;padding:10px 0 10px 12px;border:0;border-left:2px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 38%,transparent);border-radius:0;background:transparent;color:var(--dsw-alias-label-secondary)}
.dsa-main .dsa-error-card h3{font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.dsa-main .dsa-error-card p{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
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
          title: task.title ?? task.goal ?? `工作子任务 ${index + 1}`,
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
      ready: '待开始', pending: '等待处理', 'needs-decision': '需要处理', succeeded: '已完成', completed: '已完成', partial: '部分完成',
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
      if (/planner|planning model|规划模型|规划失败/i.test(raw)) {
        return { message: '任务规划暂时失败', hint: '尚未创建新的执行任务；已保留你的目标和当前进度，请重试。' }
      }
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
        sendError: null,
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
        schedulerSettingsOpen: false,
        schedulerProfiles: [],
        schedulerSettingsLoading: false,
        schedulerSettingsSaving: false,
        schedulerSettingsError: '',
        schedulerSettingsNotice: '',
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
            sending: false,
            sendError: null,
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
      return h('button', {
        ...props, type: 'button', className: 'dsa-iconbtn', title: label, 'aria-label': label, onClick,
      }, isComponent(ICONS[icon]) ? h(Icon, { of: icon, size: 16 }) : null)
    }

    function Header({ title, railOpen, onToggleRail, onOpenSchedulerSettings, buttonRef }) {
      const railLabel = railOpen ? '收起右侧栏' : '展开右侧栏'
      return h('header', { className: 'dsa-header dsa-main-head' },
        h('h1', { className: 'dsa-title', title }, title),
        h('div', { className: 'dsa-header-actions' },
          h('button', {
            type: 'button', className: 'dsa-header-action dsa-settings-action',
            'data-scheduler-settings': 'true', 'aria-label': '调度设置', title: '调度设置',
            onClick: onOpenSchedulerSettings,
          }, '调度设置'),
          h('button', {
            ref: buttonRef, type: 'button', className: 'dsa-header-action', 'aria-label': railLabel, title: railLabel,
            'aria-expanded': railOpen, 'aria-controls': 'dsa-workbench', onClick: onToggleRail,
          }, h('span', { className: 'dsa-panel-glyph', 'aria-hidden': true }, h(Icon, { of: 'panel', size: 15 })))))
    }

    const SCHEDULER_ROLE_LABELS = Object.freeze({ worker: '通用执行', reviewer: '独立复核', researcher: '资料研究', executor: '命令执行' })
    const SCHEDULER_TOOL_OPTIONS = Object.freeze(['read_file', 'list_files', 'search_files', 'write_file', 'edit_file', 'run_command', 'bash', 'pwsh', 'powershell', 'terminal', 'web_search'])
    const SCHEDULER_PERMISSION_OPTIONS = Object.freeze(['workspace.read', 'workspace.write', 'shell.execute', 'network.access', 'memory.project', 'memory.global', 'browser.use'])

    function SchedulerSettingsView({ model, dispatch }) {
      const profiles = Array.isArray(model.schedulerProfiles) ? model.schedulerProfiles : []
      const edit = (profile, field, value) => dispatch({ type: 'updateSchedulerProfile', id: profile.id, field, value })
      const toggle = (profile, field, value) => dispatch({ type: 'toggleSchedulerValue', id: profile.id, field, value })
      return h('section', { className: 'dsa-scheduler-settings', 'data-scheduler-settings-view': 'true', 'aria-label': '调度设置' },
        h('header', { className: 'dsa-scheduler-head' },
          h('button', { type: 'button', className: 'dsa-linkbtn', 'aria-label': '返回对话', onClick: () => dispatch({ type: 'closeSchedulerSettings' }) }, '← 返回'),
          h('h1', null, '调度设置')),
        h('p', { className: 'dsa-scheduler-intro' }, '自动派工角色决定各阶段的职责、模型和权限。配置只影响之后新启动的执行阶段；模型路由留空时沿用当前会话。'),
        model.schedulerSettingsLoading ? h('div', { className: 'dsa-workbench-empty', role: 'status' }, '正在读取角色设置…') : null,
        model.schedulerSettingsError ? h('div', { className: 'dsa-more-error', role: 'alert' }, model.schedulerSettingsError,
          h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => dispatch({ type: 'openSchedulerSettings' }) }, '重试')) : null,
        !model.schedulerSettingsLoading && !model.schedulerSettingsError ? h('div', { className: 'dsa-scheduler-grid' }, profiles.map(profile =>
          h('article', { key: profile.id, className: 'dsa-scheduler-card', 'data-profile-role': profile.role },
            h('h2', null, SCHEDULER_ROLE_LABELS[profile.role] ?? profile.name),
            h('label', { className: 'dsa-scheduler-field' }, '名称', h('input', { value: profile.name ?? '', maxLength: 120, 'data-profile-field': 'name',
              onChange: event => edit(profile, 'name', event.target.value) })),
            h('label', { className: 'dsa-scheduler-field' }, '职责补充', h('textarea', { value: profile.instructions ?? '', maxLength: 2400, 'data-profile-field': 'instructions',
              placeholder: '补充这一角色的工作重点', onChange: event => edit(profile, 'instructions', event.target.value) })),
            h('label', { className: 'dsa-scheduler-field' }, '模型', h('input', { value: profile.model ?? '', maxLength: 200, 'data-profile-field': 'model',
              placeholder: '留空使用当前会话模型', onChange: event => edit(profile, 'model', event.target.value || null) })),
            h('label', { className: 'dsa-scheduler-field' }, '供应商', h('input', { value: profile.provider ?? '', maxLength: 200, 'data-profile-field': 'provider',
              placeholder: '留空使用当前会话供应商', onChange: event => edit(profile, 'provider', event.target.value || null) })),
            h('div', null, h('div', { className: 'dsa-scheduler-label' }, '工具白名单'), h('div', { className: 'dsa-scheduler-checks' },
              SCHEDULER_TOOL_OPTIONS.map(tool => h('label', { key: tool, className: 'dsa-scheduler-check' },
                h('input', { type: 'checkbox', checked: profile.tools?.includes(tool) === true, 'data-profile-tool': tool,
                  onChange: () => toggle(profile, 'tools', tool) }), tool)))),
            h('div', null, h('div', { className: 'dsa-scheduler-label' }, '授权范围'), h('div', { className: 'dsa-scheduler-checks' },
              SCHEDULER_PERMISSION_OPTIONS.map(permission => h('label', { key: permission, className: 'dsa-scheduler-check' },
                h('input', { type: 'checkbox', checked: profile.permissions?.includes(permission) === true, 'data-profile-permission': permission,
                  onChange: () => toggle(profile, 'permissions', permission) }), permission)))),
            h('div', { className: 'dsa-scheduler-note' }, profile.enabled === false ? '此角色已停用' : '启用中；凭据由 DSH 模型路由管理，不会写进角色档案。')))) : null,
        h('footer', { className: 'dsa-scheduler-footer' },
          h('span', { className: 'dsa-scheduler-status', role: 'status', 'aria-live': 'polite' }, model.schedulerSettingsError || model.schedulerSettingsNotice || ''),
          !model.schedulerSettingsLoading ? h('button', { type: 'button', className: 'dsa-chip', disabled: model.schedulerSettingsSaving || profiles.length !== 4,
            onClick: () => dispatch({ type: 'saveSchedulerSettings' }) }, model.schedulerSettingsSaving ? '正在保存…' : '保存设置') : null))
    }

    function UserMessage(props) {
      const pending = props.message.pending === true
      const [expanded, setExpanded] = react.useState(false)
      const text = String(props.message.text ?? '')
      const longPrompt = text.length > 280
      const promptId = `dsa-prompt-${props.preview ? 'preview' : 'main'}-${String(props.message.id ?? '').replace(/[^A-Za-z0-9_-]/gu, '-')}`
      const bubble = UserMessageBubble
        ? h(UserMessageBubble, { className: pending ? 'dsa-bubble-pending' : undefined }, text)
        : h('div', { className: 'dsa-bubble', 'data-pending': pending ? 'true' : 'false' }, text)
      return h('div', { className: 'dsa-user', style: pending ? { opacity: 0.6 } : undefined },
        longPrompt
          ? h('div', { className: 'dsa-prompt', 'data-long-prompt': 'true' },
              h('div', {
                id: promptId, className: 'dsa-bubble dsa-prompt-text',
                'data-prompt-text': 'true', 'data-expanded': expanded ? 'true' : 'false',
              }, text),
              h('button', {
                type: 'button', className: 'dsa-linkbtn dsa-prompt-toggle',
                'data-prompt-toggle': 'true', 'aria-controls': promptId,
                'aria-expanded': expanded ? 'true' : 'false',
                onClick: () => setExpanded(value => !value),
              }, expanded ? '收起原文' : '展开原文'))
          : bubble,
        props.failed
          ? h('div', { className: 'dsa-send-failure', role: 'status', title: failureDetail(props.failed) }, FAILED_TURN_TEXT)
          : null)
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
    const FAILED_TURN_TEXT = '处理失败，请重发'
    const failureDetail = message => {
      const text = String(message?.text ?? '').replace(/^这条消息未处理完成。\s*/u, '').trim()
      return text && text !== FAILED_TURN_TEXT ? text : undefined
    }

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

    function AssistantMessage({ message, suppressText = false, suppressReceipt = false, conversationOnly = false }) {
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
      const displayText = String(message.text ?? '')
      const markdown = displayText && !suppressText
        ? h(MarkdownContent, { text: displayText })
        : null
      const guardedMarkdown = markdown
        ? (MarkdownBoundary ? h(MarkdownBoundary, { messageId: message.id, text: displayText }, markdown) : markdown)
        : null
      if (message.artifact) {
        children.push(h('section', {
          key: 'artifact', className: 'dsa-artifact-message', 'data-artifact-card': 'true',
          'aria-label': `产物：${artifactFileName(message.artifact)}`,
        },
          h('header', { className: 'dsa-artifact-message-head' },
            FileTypeIcon ? h(FileTypeIcon, { path: message.artifact.href ?? message.artifact.path ?? artifactFileName(message.artifact), size: 17 }) : null,
            h('span', null, artifactFileName(message.artifact))),
          guardedMarkdown ? h('div', { className: 'dsa-artifact-message-body' }, guardedMarkdown) : null))
      } else if (guardedMarkdown) {
        children.push(h('div', { key: 'text', className: 'dsa-assistant-bubble' }, guardedMarkdown))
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
      const receipt = conversationOnly ? null : RECEIPT_LABELS[message.receipt]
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
          'data-receipt-id': message.id, 'data-task-id': message.taskId ?? task?.id ?? undefined,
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
        kind: 'worker', kindLabel: '后台对话', parentTitle: cleanRunTitle(task),
        phaseOrdinal: phaseOrdinal(task, item.phaseId), phaseCount: task.phases?.length || null,
      }))
      const phases = (task?.phases ?? []).filter(item => item.runId)
      const uniquePhases = [...new Map(phases.map(item => [item.runId, item])).values()]
      if (uniquePhases.length > 1) return uniquePhases.map(item => ({
        ...item, id: item.runId, runId: item.runId, background: true,
        kind: 'phase', kindLabel: '阶段', parentTitle: cleanRunTitle(task),
        phaseOrdinal: phaseOrdinal(task, item.id), phaseCount: task.phases?.length || null,
      }))
      return []
    }

    function DispatchStrip({ items, onOpen, selectedId }) {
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
          const phaseMeta = item.phaseOrdinal ? `阶段 ${item.phaseOrdinal}${item.phaseCount ? `/${item.phaseCount}` : ''}` : item.kindLabel === '后台对话' ? '后台对话' : item.kindLabel === '阶段' ? '阶段' : '目标'
          return h('div', { key: item.id, role: 'listitem' }, h('button', {
            type: 'button', className: 'dsa-dispatch-card', 'data-status': item.status,
            'data-dispatch-id': item.id, 'data-current': selectedId === item.id, 'aria-current': selectedId === item.id ? 'page' : undefined,
            'aria-label': `打开${item.kindLabel ?? '会话'} ${title}`, onClick: () => onOpen(item),
          }, h('span', { className: 'dsa-dispatch-orb', 'aria-hidden': true }),
            h('span', { className: 'dsa-dispatch-copy' },
              h('span', { className: 'dsa-dispatch-title' }, h('strong', null, title),
                item.kindLabel ? h('span', { className: 'dsa-dispatch-badge' }, item.kindLabel) : null),
              h('span', { className: 'dsa-dispatch-meta' }, `${phaseMeta} · ${item.parentTitle || '超级智能体'}`),
              h('span', { className: 'dsa-dispatch-meta' }, `${friendlyStatus(item.status)}${elapsed ? ` · ${elapsed}` : ''}`)),
            h(Icon, { of: 'right', size: 14 })))
        }))
    }

    function Transcript(props) {
      const tasks = new Map([...(props.model.focusedBench?.goals ?? []), ...(props.model.focusedBench?.runs ?? []),
        ...(props.model.workbench?.goals ?? []), ...(props.model.workbench?.runs ?? [])].map(task => [task.id, task]))
      // Keep the established phase de-duplication rule, but never recreate task
      // receipts or dispatch strips inside an ordinary conversation.
      const primaryCard = new Map()
      for (const message of props.model.messages) {
        if (message.role !== 'assistant') continue
        for (const targetId of new Set(message.taskIds ?? (message.taskId ? [message.taskId] : []))) {
          const current = primaryCard.get(targetId)
          if (!current || (current.phaseId && !message.phaseId)) primaryCard.set(targetId, message)
        }
      }
      // A failed turn belongs to the user row it answered, not to a reply bubble.
      const userIds = new Set(props.model.messages.filter(message => message.role === 'user').map(message => message.id))
      const failedReplies = new Map()
      for (const message of props.model.messages) {
        if (message.role !== 'assistant' || message.error !== true) continue
        failedReplies.set(String(message.id ?? '').replace(/^reply-/u, ''), message)
      }
      const visibleMessages = []
      for (const message of props.model.messages) {
        const targets = message.role === 'assistant' ? [...new Set(message.taskIds ?? (message.taskId ? [message.taskId] : []))] : []
        const targetId = targets[0] ?? null
        const duplicatePhase = Boolean(message.phaseId && message.runId && targetId && primaryCard.get(targetId) !== message)
        const receiptText = userFacingText(message.text, 120)
        const internalReceipt = isTaskReceiptText(receiptText) || /请只在|实际调用|不要修改|这是一个|操作：/u.test(receiptText)
        if (message.role === 'assistant' && message.error === true
          && failedReplies.get(String(message.id ?? '').replace(/^reply-/u, '')) === message
          && userIds.has(String(message.id ?? '').slice('reply-'.length))) continue
        if (message.role === 'assistant' && (duplicatePhase || internalReceipt || (!message.text && !message.artifact))) continue
        const previous = visibleMessages.at(-1)
        const signature = value => JSON.stringify([
          normalizedSessionTitle(value.text), value.artifact?.href ?? value.artifact?.path ?? '', value.reasoning ?? '',
          value.tools ?? [], value.status ?? null, value.interrupted === true, value.receipt ?? null,
        ])
        if (message.role === 'assistant' && previous?.role === 'assistant'
          && signature(message) === signature(previous)) {
          visibleMessages[visibleMessages.length - 1] = message
          continue
        }
        visibleMessages.push(message)
      }
      const rows = visibleMessages.map(message => {
        const content = message.role === 'user'
          ? h(UserMessage, { message, preview: props.preview === true, failed: failedReplies.get(message.id) ?? null })
          : message.error === true
            ? h('div', { className: 'dsa-send-failure', role: 'status', title: failureDetail(message) }, FAILED_TURN_TEXT)
            : h(AssistantMessage, { message, conversationOnly: true })
        return h('div', {
          key: message.id, className: `dsa-msg message ${message.role}`,
          'data-message': message.id, 'data-message-role': message.role,
        }, content)
      })
      if (props.model.typing) {
        rows.push(h('div', { key: 'typing', className: 'dsa-typing', 'data-message-role': 'assistant' },
          StateDot ? h(StateDot, { state: 'ongoing', size: 10 }) : null,
          TextShimmer ? h(TextShimmer, { active: true }, '正在处理消息…') : '正在处理消息…'))
      }
      return h('div', {
        className: 'dsa-scroll', ref: props.scrollRef, role: 'log', 'aria-live': 'polite',
        'aria-label': props.preview ? '会话预览' : '对话', 'data-conversation': props.preview ? 'preview' : 'main',
      }, h('div', { className: 'dsa-flow' }, rows, props.footer ?? null))
    }

    function PendingActions({ model, onAnswer, onGoalAction, onDecide }) {
      const items = []
      const [open, setOpen] = react.useState(false)
      const shown = new Set()
      const inbox = model.workbench?.inbox ?? []
      const addApproval = entry => {
        const risk = approvalRiskView(entry)
        items.push(h('div', { key: `approval:${entry.id}`, className: 'dsa-pending-item', 'data-pending-kind': 'approval' },
          h('div', { className: 'dsa-pending-text' }, risk.impact),
          h('div', { className: 'dsa-pending-actions' },
            [['reject', '拒绝'], ['allow', '允许一次'], ['allow-tool', '本会话都放行']]
              .filter(([decision]) => decision !== 'allow-tool' || entry.ownerSessionId === model.sessionId)
              .map(([decision, label]) => h('button', {
                key: decision, type: 'button', className: 'dsa-linkbtn',
                disabled: model.approvalBusy?.[entry.id] === true,
                onClick: () => onDecide?.(entry.id, decision),
              }, label)))))
      }
      const addDecision = (goal, entry) => {
        const item = entry.item ?? {}
        const key = `decision:${item.id}`
        if (item.source?.kind === 'human') {
          const verified = item.source.runtimeVerified === true
          const retry = !verified || item.source.headless
          const action = (stop) => h('button', {
            key: stop ? 'stop' : 'answer', type: 'button', className: 'dsa-linkbtn', disabled: model.goalBusy,
            onClick: () => onGoalAction?.(goal.id, 'answer', {
              decisionId: item.id,
              answer: stop ? 'stop' : retry ? '请重新检查页面' : '已完成，请重新检查页面并继续',
              note: stop ? '' : retry ? '请重新检查页面' : '已完成，请重新检查页面并继续',
            }, entry.sessionId),
          }, stop ? '停止' : retry ? '重新检查页面' : '我已完成，继续')
          items.push(h('div', { key, className: 'dsa-pending-item', 'data-pending-kind': 'decision' },
            h('div', { className: 'dsa-pending-text' }, verified ? item.question : '这条旧的登录请求需要重新检查'),
            h('div', { className: 'dsa-pending-actions' }, action(false), action(true))))
          return
        }
        const labels = { accept: '接受验收', retry: '换做法重试', skip: '跳过此阶段', stop: '停止目标', continue: '继续' }
        const options = (Array.isArray(item.options) ? item.options : []).filter(answer => answer !== 'answer')
        items.push(h('div', { key, className: 'dsa-pending-item', 'data-pending-kind': 'decision' },
          h('div', { className: 'dsa-pending-text' },
            decisionLead(userFacingText(item.summary || item.question, 200)) || '需要你决定下一步'),
          options.length ? h('div', { className: 'dsa-pending-actions' }, options.map(answer => h('button', {
            key: answer, type: 'button', className: 'dsa-linkbtn', disabled: model.goalBusy,
            onClick: () => onGoalAction?.(goal.id, answer, undefined, entry.sessionId),
          }, labels[answer] ?? answer))) : null))
      }
      const addQuestion = (runId, entry, owner) => {
        items.push(h('div', { key: `question:${entry.item?.id}`, className: 'dsa-pending-item', 'data-pending-kind': 'question' },
          h(QuestionCard, {
            item: entry.item ?? entry, compact: true,
            onAnswer: answer => onAnswer?.(runId, entry.item?.id, answer, '', owner),
          })))
      }
      for (const entry of Array.isArray(model.approvals) ? model.approvals : []) {
        if (!entry?.id || shown.has(entry.id)) continue
        shown.add(entry.id)
        addApproval(entry)
      }
      for (const goal of model.workbench?.goals ?? []) {
        for (const entry of goalPendingEntries(goal, inbox)) {
          if (!entry.item?.id || shown.has(entry.item.id)) continue
          shown.add(entry.item.id)
          if (entry.goalId) shown.add(entry.goalId)
          addDecision(goal, entry)
        }
      }
      for (const run of Array.isArray(model.runs) ? model.runs : []) {
        for (const item of actionableAttention(run)) {
          if (!item?.id || shown.has(item.id)) continue
          shown.add(item.id)
          shown.add(run.id)
          addQuestion(run.id, { item }, run.parentSessionId ?? run.ownerSessionId)
        }
      }
      for (const entry of inbox) {
        if (entry.resolvedAt || entry.answeredAt) continue
        const itemId = entry.item?.id
        if (itemId && shown.has(itemId)) continue
        if (itemId) shown.add(itemId)
        if (entry.runId) shown.add(entry.runId)
        if (entry.goalId) shown.add(entry.goalId)
        if (entry.kind === 'approval') addApproval(entry.item ?? {})
        else if (entry.kind === 'decision') addDecision({ id: entry.goalId }, entry)
        else addQuestion(entry.runId, entry, entry.sessionId)
      }
      if (!items.length) return null
      // 长期挂着两三条待处理时，整块会一直占掉对话底部；默认收成一行，
      // 数字和圆点说明有东西等决定，展开后才是完整正文与操作。
      if (!open && items.length > 1) {
        return h('button', {
          type: 'button', className: 'dsa-pending-bar', 'aria-expanded': false,
          onClick: () => setOpen(true),
        },
        h('span', { className: 'dsa-pending-dot', 'aria-hidden': 'true' }),
        h('span', { className: 'dsa-pending-bar-label' }, `${items.length} 项需要你决定`),
        h('span', { className: 'dsa-pending-bar-hint' }, '展开'))
      }
      return h('div', { className: 'dsa-pending', 'aria-label': '需要你处理' },
        h('div', { className: 'dsa-pending-head' },
          h('div', { className: 'dsa-pending-title' }, items.length > 1 ? `需要你处理（${items.length} 项）` : '需要你处理'),
          items.length > 1
            ? h('button', { type: 'button', className: 'dsa-pending-collapse', onClick: () => setOpen(false) }, '收起')
            : null),
        items)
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
      const { disabled, onSend, minimal = false } = props
      const [text, setText] = react.useState('')
      const [insertHint, setInsertHint] = react.useState('')
      const [dragging, setDragging] = react.useState(false)
      const [voiceState, setVoiceState] = react.useState('idle')
      const [voiceHint, setVoiceHint] = react.useState('')
      const areaRef = react.useRef(null)
      const fileRef = react.useRef(null)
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
        : isComponent(ICONS.mic) ? h(Icon, { of: 'mic', size: 16 }) : null)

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
        pickFile: () => pickFile(),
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
        onDragEnter: dragEnter,
        onDragOver: dragOver,
        onDragLeave: dragLeave,
        onDrop: drop,
      },
        insertHint ? h('div', { className: 'dsa-hint dsa-composer-hint', role: 'status' }, insertHint) : null,
        dragging ? h('div', { className: 'dsa-hint dsa-composer-hint', role: 'status' }, '松开即可放进当前工作区') : null,
        h('div', { className: 'dsa-card' },
          props.model.reply ? (QuotePreview
            ? h(QuotePreview, {
              text: props.model.reply.text,
              removal: { label: clearLabel, onRemove: props.onClearReply },
            })
            : h('div', { className: 'dsa-quote' },
              h('span', null, props.model.reply.text),
              h('button', { type: 'button', className: 'dsa-linkbtn', onClick: props.onClearReply, 'aria-label': clearLabel }))) : null,
          h('div', { className: 'dsa-composer-scroll' },
            h('div', { className: 'dsa-composer-grow' },
              h('textarea', {
                ref: areaRef,
                className: 'dsa-input',
                rows: 1,
                value: text,
                'aria-label': scoped ? '任务补充要求' : '给超级智能体发消息',
                placeholder: scoped ? '补充这项任务的要求…' : '想做什么，直接跟我说…',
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
              }))),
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
            minimal ? null : h('div', { className: 'dsa-compose-tools' },
              h('button', {
                type: 'button', className: 'dsa-add', 'aria-label': '添加文件',
                disabled: disabled || scoped || sending || props.uploading === true,
                title: scoped ? '任务补充模式不支持添加文件' : '添加文件',
                onClick: pickFile,
              }, props.uploading ? h('span', { className: 'dsa-spin' }) : h(Icon, { of: 'plus', size: 14 }))),
            h('div', { className: 'dsa-trailing' },
              tipped(sendLabel, h('button', {
                  type: 'button',
                  className: 'dsa-send',
                  'aria-label': sendLabel,
                  'data-sending': sending ? 'true' : undefined,
                  title: sending ? '仅停止等待；不会撤销已经送达的任务' : sendLabel,
                  disabled: sending ? false : disabled || !text.trim(),
                  onClick: sending ? props.onStopSending : submit,
                }, isComponent(ICONS.stop) ? h(Icon, { of: sending ? 'stop' : 'send', size: 15 }) : null), 'top'))))
      )
    }

    function timeValue(...values) {
      for (const value of values) {
        if (typeof value === 'number') {
          if (Number.isFinite(value)) return value
          continue
        }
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

    function latestTaskField(left, right) {
      if (right === undefined || right === null) return left
      if (left === undefined || left === null) return right
      return timeValue(right) > timeValue(left) ? right : left
    }

    function newestTaskRecord(previous, next) {
      if (!previous) return next
      const newer = timeValue(next.updatedAt, next.finishedAt, next.createdAt)
        >= timeValue(previous.updatedAt, previous.finishedAt, previous.createdAt) ? next : previous
      return {
        ...previous, ...newer,
        updatedAt: latestTaskField(previous.updatedAt, next.updatedAt),
        finishedAt: latestTaskField(previous.finishedAt, next.finishedAt),
      }
    }

    function taskRecordMap(...lists) {
      const records = new Map()
      for (const list of lists) {
        for (const item of list) {
          if (!item?.id) continue
          records.set(item.id, newestTaskRecord(records.get(item.id), item))
        }
      }
      return records
    }

    /** Goals own their phase runs; never render the same work as two tasks. */
    function workspaceTasks(goals = [], runs = []) {
      const goalMap = taskRecordMap(goals)
      const phaseRunIds = new Set([...goalMap.values()].flatMap(goal => (goal.phases ?? []).map(phase => phase.runId).filter(Boolean)))
      const result = [...goalMap.values()]
      for (const run of taskRecordMap(runs).values()) {
        if (goalMap.has(run.id) || goalMap.has(run.goalId)
          || (run.origin?.kind === 'long-goal' && goalMap.has(run.origin.goalId))
          || phaseRunIds.has(run.id)) continue
        result.push(run)
      }
      return result
    }

    function taskWorkspace(model, task) {
      const owner = task.ownerSessionId ?? task.parentSessionId ?? task.sessionId ?? null
      const known = owner ? model.workbench?.sessionProjects?.[owner] : null
      const cwd = known?.cwd ?? (typeof task.project === 'string' ? task.project : task.project?.cwd) ?? null
      return { cwd, name: known?.name ?? task.project?.name ?? cwd ?? '默认工作区' }
    }

    function overviewArtifacts(model) {
      const goals = taskRecordMap(listOf(model.goals), listOf(model.workbench?.goals))
      const tasks = taskRecordMap(listOf(model.tasks), listOf(model.workbench?.tasks))
      const runs = taskRecordMap(listOf(model.runs), listOf(model.workbench?.runs))
      const relatedId = value => typeof value === 'string' ? value : value?.sessionId ?? value?.id ?? null
      const ownerOf = (...values) => values.map(relatedId).find(value => typeof value === 'string' && value) ?? undefined
      const found = new Map()
      const add = (item, source) => {
        const href = item.href ?? item.path ?? ''
        const linkedId = item.runId ?? item.taskId ?? source?.id
        const linked = runs.get(linkedId) ?? tasks.get(linkedId) ?? goals.get(linkedId) ?? source
        const workspace = taskWorkspace(model, linked ?? {})
        const ownerSessionId = ownerOf(item.ownerSessionId, item.parentSessionId, item.sessionId,
          item.owner, item.parent, linked?.ownerSessionId, linked?.parentSessionId, linked?.sessionId,
          linked?.owner, linked?.parent)
        const descriptor = {
          ...item, id: item.id ?? `${linked?.id ?? 'unknown'}:${href}`, href, path: item.path ?? href,
          name: item.name ?? String(item.href ?? item.path ?? '').split(/[\\/]/).pop() ?? '',
          fileName: artifactFileName(item),
          runId: item.runId ?? linked?.id,
          ownerSessionId,
          project: item.project ?? workspace.cwd, goal: item.goal ?? linked?.goal,
          runStatus: item.runStatus ?? linked?.status, kind: artifactKind(item),
          at: item.at ?? item.createdAt ?? item.finishedAt ?? linked?.finishedAt ?? linked?.updatedAt ?? linked?.createdAt,
        }
        found.set(descriptor.id, descriptor)
      }
      for (const source of [...goals.values(), ...tasks.values(), ...runs.values()]) {
        for (const item of artifactsOf(source)) add(item, source)
      }
      for (const item of [...listOf(model.artifacts), ...listOf(model.workbench?.artifacts)]) {
        const href = item.href ?? item.path ?? ''
        const key = item.id ?? `${item.runId ?? item.taskId ?? 'unknown'}:${href}`
        for (const [knownKey, known] of found) {
          if (knownKey === key || ((item.runId || item.taskId) && known.runId === (item.runId ?? item.taskId) && known.href === href)) found.delete(knownKey)
        }
        add(item, runs.get(item.runId) ?? tasks.get(item.taskId) ?? goals.get(item.taskId))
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

    function normalizedSessionTitle(title) {
      return typeof title === 'string' ? title.normalize('NFKC').trim().replace(/\s+/gu, ' ') : ''
    }

    function sessionTitle(model, sessionId) {
      const session = (model.workbench?.sessions ?? []).find(item => (item.sessionId ?? item.id) === sessionId)
      return session?.title || '未命名会话'
    }

    /** One-line page title: the product name on the superagent page, the session name in a session detail. */
    function conversationTitle(model) {
      if (Number(model.routerRevision) >= 0) return PANEL_LABEL
      const sessionId = model.workbench?.sessionId ?? model.sessionId ?? null
      const named = sessionId ? sessionTitle(model, sessionId) : ''
      if (named && named !== '未命名会话') return named
      const first = (model.messages ?? []).find(message => message.role === 'user' && String(message.text ?? '').trim())
      const text = first ? normalizedSessionTitle(first.text).slice(0, 30) : ''
      return text || PANEL_LABEL
    }

    function sessionPreviewText(task) {
      if (!task) return ''
      if (task.report) {
        const report = userFacingText(task.report, 180)
        if (report && !isTechnicalRunText(report)) return report
      }
      return runSummary(task) || task.summary || task.phaseSummary || task.resultSummary || ''
    }

    function taskIdentity(task = {}) {
      if (task.taskKey) return `task-key:${task.taskKey}`
      const goalId = task.goalId ?? task.origin?.goalId
      if (goalId) return `goal:${goalId}`
      return task.id ? `task:${task.id}` : ''
    }

    function sessionTaskIdentity(session, tasks = []) {
      const direct = session.taskKey ? `task-key:${session.taskKey}`
        : session.goalId ? `goal:${session.goalId}`
          : session.taskId ? `task:${session.taskId}`
            : session.task?.taskKey ? `task-key:${session.task.taskKey}`
              : session.task?.goalId ? `goal:${session.task.goalId}`
                : session.task?.id ? `task:${session.task.id}` : ''
      if (direct) return direct
      const sessionId = session.sessionId ?? session.id
      if (!sessionId) return ''
      for (const task of tasks) {
        const linked = new Set([task.ownerSessionId, task.parentSessionId, task.sessionId,
          ...Object.values(task.phaseSessionIds ?? {})].filter(Boolean))
        if (linked.has(sessionId)) return taskIdentity(task)
      }
      return ''
    }

    function taskSessionIds(task = {}) {
      const related = value => value?.sessionId ?? value?.id ?? value
      return new Set([task.ownerSessionId, task.parentSessionId, task.sessionId, task.ownerId, task.parentId,
        related(task.owner), related(task.parent), ...Object.values(task.phaseSessionIds ?? {})]
        .filter(value => typeof value === 'string' && value))
    }

    function sessionParentIds(session = {}) {
      const related = value => value?.sessionId ?? value?.id ?? value
      return [session.parentSessionId, session.ownerSessionId, session.parentId, session.ownerId,
        related(session.parent), related(session.owner)]
        .filter(value => typeof value === 'string' && value)
    }

    function isTaskSession(session, tasks = [], sessions = []) {
      if (!session) return false
      if (session.taskOwned === true) return true
      if ([session, session.task].some(value => value && (value.taskKey || value.goalId || value.taskId
        || (value !== session && value.id)))) return true
      if (['task', 'superagent', 'superagent-task', 'long-goal'].includes(session.kind ?? session.origin?.kind)) return true
      const sessionId = session.sessionId ?? session.id
      // The Host creates plugin execution sessions with this reserved prefix;
      // ordinary sessions may share a title but never inherit this identity.
      if (typeof sessionId === 'string' && /^(?:session[-_:])?superagent(?:[-_:]|$)/iu.test(sessionId)) return true
      const taskIds = new Set(tasks.flatMap(task => [...taskSessionIds(task)]))
      if (taskIds.has(sessionId)) return true
      const byId = new Map(sessions.map(item => [item.sessionId ?? item.id, item]))
      const pending = sessionParentIds(session)
      const visited = new Set()
      while (pending.length) {
        const parentId = pending.shift()
        if (visited.has(parentId)) continue
        visited.add(parentId)
        if (taskIds.has(parentId)) return true
        const parent = byId.get(parentId)
        if (parent) pending.push(...sessionParentIds(parent))
      }
      return false
    }

    function homePreviewText(value, title) {
      const text = userFacingText(value, 120)
      if (!text || isTechnicalRunText(text)) return ''
      const compact = value => normalizedSessionTitle(value).replace(/[。.!！?？\s]/gu, '').toLowerCase()
      if (compact(plainDetailText(value)) === compact(title) || compact(text) === compact(title)) return ''
      if (/^(?:打开会话|点击(?:查看|打开)|查看完整|已收到|收到|已接下|已登记|好的|明白|我会|正在处理|正在为你|任务已(?:完成|结束)|已为你)/u.test(text)) return ''
      return text
    }

    function recentSessionEntries(model) {
      const found = new Map()
      const sessions = model.workbench?.sessions ?? []
      const tasks = workspaceTasks(model.workbench?.goals ?? [], model.workbench?.runs ?? [])
      for (const session of sessions) {
        const sessionId = session.sessionId ?? session.id
        // Any task identity belongs only in the rightbar, even when legacy
        // session payloads omit taskOwned.
        if (!sessionId || session.blank || isTaskSession(session, tasks, sessions)) continue
        const identity = sessionTaskIdentity(session, tasks)
        const key = identity || `session:${sessionId}`
        const title = normalizedSessionTitle(session.title) || '未命名会话'
        const candidate = {
          sessionId, title, identity, session,
          preview: homePreviewText(session.preview || session.lastAssistant, title),
          updated: timeValue(session.updatedAt, session.createdAt),
        }
        if (!candidate.preview) {
          const latest = [...(session.messages ?? [])].reverse().find(message => message.role === 'assistant')
          candidate.preview = homePreviewText(latest?.text, title)
        }
        const previous = found.get(key)
        if (!previous || candidate.updated >= previous.updated) found.set(key, candidate)
      }
      if (model.sessionId && model.messages.length) {
        const listed = sessions.find(item => (item.sessionId ?? item.id) === model.sessionId)
        const session = listed ?? { sessionId: model.sessionId }
        if (!session.blank && !isTaskSession(session, tasks, sessions)) {
          const identity = sessionTaskIdentity(session, tasks)
          const key = identity || `session:${model.sessionId}`
          const title = normalizedSessionTitle(session.title) || '未命名会话'
          const latest = [...model.messages].reverse().find(message => message.role === 'assistant')
          const updated = Math.max(timeValue(session.updatedAt, session.createdAt),
            ...model.messages.map(message => typeof message.at === 'number' ? message.at : timeValue(message.at, message.createdAt)))
          const previous = found.get(key)
          if (!previous || updated >= previous.updated) found.set(key, {
            sessionId: model.sessionId, title, identity, session: { ...session, updatedAt: session.updatedAt ?? updated },
            preview: homePreviewText(latest?.text, title), updated,
          })
        }
      }
      return [...found.values()]
        .sort((left, right) => right.updated - left.updated)
        .slice(0, 6)
    }

    function sessionPreview(model, selection) {
      if (selection && !selection.sessionId) return null
      const sessionId = selection?.sessionId ?? model.sessionId
      const listed = (model.workbench?.sessions ?? []).find(item => (item.sessionId ?? item.id) === sessionId)
      const tasks = workspaceTasks(model.workbench?.goals ?? [], model.workbench?.runs ?? [])
      const selectedRun = selection?.taskId
        ? (model.workbench?.runs ?? []).find(item => item.id === selection.taskId)
        : null
      const task = selection?.taskId ? tasks.find(item => item.id === selection.taskId) ?? selectedRun
        : tasks.find(item => (item.ownerSessionId ?? item.parentSessionId ?? item.sessionId) === sessionId)
      const relatedRun = task && !task.report
        ? (model.workbench?.runs ?? []).filter(run => run.goalId === task.id
          || (task.phases ?? []).some(phase => phase.runId === run.id))
          .sort((left, right) => timeValue(right.finishedAt, right.updatedAt, right.createdAt)
            - timeValue(left.finishedAt, left.updatedAt, left.createdAt))[0]
        : null
      const source = relatedRun ?? task
      const title = selection?.title || listed?.title || selection?.artifact?.goal || selection?.artifact?.runGoal
        || (task ? cleanRunTitle(task) : '') || '未命名会话'
      let messages
      if (sessionId === model.sessionId && model.messages.length) messages = model.messages
      else if (Array.isArray(listed?.messages)) messages = listed.messages
      else {
        const userText = listed?.first || task?.goal || task?.title || ''
        const assistantText = listed?.preview || listed?.lastAssistant || sessionPreviewText(source)
          || (source?.report ? userFacingText(source.report, 360) : '')
          || (task ? friendlyStatus(task.status) : '')
        messages = [
          ...(userText ? [{ id: `preview-user-${sessionId}`, role: 'user', text: userText, at: task?.createdAt }] : []),
          ...(assistantText ? [{ id: `preview-assistant-${sessionId}`, role: 'assistant', text: assistantText,
            at: task?.finishedAt ?? task?.updatedAt }] : []),
        ]
      }
      messages = messages.filter(message => message?.text || message?.artifact)
      if (selection?.artifact) {
        const artifactKey = selection.artifact.href ?? selection.artifact.path ?? selection.artifact.id
        const assistantIndex = messages.findIndex(message => message.role === 'assistant'
          && artifactKey && (message.artifact?.href ?? message.artifact?.path ?? message.artifact?.id) === artifactKey)
        if (assistantIndex >= 0) {
          messages = messages.map((message, index) => index === assistantIndex
            ? { ...message, artifact: selection.artifact } : message)
        } else {
          messages = [...messages, { id: `preview-artifact-${sessionId}`, role: 'assistant', text: '',
            artifact: selection.artifact, at: selection.artifact.at }]
        }
      }
      return { sessionId, title, messages }
    }

    function recentTaskTitle(model, task) {
      const raw = task.title || task.goal
      if (raw && ![task.id, task.goalId, task.taskId, task.runId].includes(String(raw))) return summarizeRunTitle(raw)
      return cleanRunTitle(task)
    }

    function recentTaskEntries(model) {
      const goals = [...listOf(model.goals), ...listOf(model.workbench?.goals)]
      const runs = [...listOf(model.tasks), ...listOf(model.workbench?.tasks),
        ...listOf(model.runs), ...listOf(model.workbench?.runs)]
      const sorted = workspaceTasks(goals, runs)
        .sort((left, right) => timeValue(right.updatedAt, right.finishedAt, right.createdAt)
          - timeValue(left.updatedAt, left.finishedAt, left.createdAt)
          || Number(right.id === model.selectedGoalId) - Number(left.id === model.selectedGoalId))
      const groups = []
      for (const task of sorted) {
        const identity = taskIdentity(task)
        const sessionId = task.ownerSessionId ?? task.parentSessionId ?? task.sessionId
        const matches = groups.filter(group => (identity && group.identities.has(identity))
          || (sessionId && group.sessions.has(sessionId)))
        const group = matches[0] ?? { task, identities: new Set(), sessions: new Set() }
        for (const match of matches) {
          for (const value of match.identities) group.identities.add(value)
          for (const value of match.sessions) group.sessions.add(value)
          groups.splice(groups.indexOf(match), 1)
        }
        if (identity) group.identities.add(identity)
        if (sessionId) group.sessions.add(sessionId)
        groups.push(group)
      }
      return groups.map(group => group.task)
    }

    function Rail(props) {
      const { model, selectedSession } = props
      const [expanded, setExpanded] = react.useState(false)
      const [searchOpen, setSearchOpen] = react.useState(false)
      const [query, setQuery] = react.useState('')
      const railRef = react.useRef(null)
      const searchInputRef = react.useRef(null)
      const preview = selectedSession ? sessionPreview(model, selectedSession) : null
      const tasks = recentTaskEntries(model)
      const artifacts = overviewArtifacts(model)
      const visibleTasks = expanded ? tasks : tasks.slice(0, 6)
      const visibleArtifacts = expanded ? artifacts : artifacts.slice(0, 6)
      const canExpand = tasks.length > 6 || artifacts.length > 6
      const runMap = taskRecordMap(listOf(model.runs), listOf(model.workbench?.runs),
        listOf(model.tasks), listOf(model.workbench?.tasks), listOf(model.goals), listOf(model.workbench?.goals))
      react.useEffect(() => {
        if (typeof document === 'undefined') return
        const active = document.activeElement
        if (active !== document.body && !railRef.current?.contains(active)) return
        const target = preview
          ? railRef.current?.querySelector('[data-rail-back]')
          : searchOpen
            ? railRef.current?.querySelector('[data-rail-search-input]')
            : railRef.current?.querySelector('.dsa-side-head button')
        target?.focus?.({ preventScroll: true })
      }, [selectedSession?.taskId, selectedSession?.artifactId, selectedSession?.sessionId, searchOpen])
      const select = selection => props.onSelect(selection)
      // Worker sessions belong to a run, but the rail lists the sessions
      // themselves: opening one hands it to DSH's native subagent chat instead
      // of rendering a second conversation inside the panel.
      const childSessions = (() => {
        const seen = new Set()
        const rows = []
        for (const run of model.workbench?.runs ?? []) {
          for (const task of run.subtasks ?? []) {
            const childId = task?.childId
            if (!childId || seen.has(childId)) continue
            seen.add(childId)
            rows.push({
              childId,
              parentId: run.parentSessionId ?? run.ownerSessionId ?? run.sessionId ?? model.sessionId,
              title: task.title || task.goal || run.title || '子会话',
              mode: task.mode ?? task.childMode,
              status: task.status ?? 'unknown',
              updated: timeValue(task.updatedAt, task.finishedAt, task.startedAt, run.updatedAt, run.createdAt),
            })
          }
        }
        return rows.sort((left, right) => right.updated - left.updated).slice(0, 8)
      })()
      const openSearch = () => {
        setSearchOpen(true)
        setTimeout(() => searchInputRef.current?.focus?.({ preventScroll: true }), 0)
      }
      const closeSearch = () => {
        setSearchOpen(false)
        setQuery('')
      }
      const head = h('header', { className: 'dsa-side-head' },
        preview ? h(IconButton, { icon: 'back', label: '返回最近任务', 'data-rail-back': 'true', onClick: props.onBack }) : null,
        searchOpen
          ? h('div', { className: 'dsa-side-head-search' },
              h(Icon, { of: 'search', size: 15 }),
              h('input', {
                type: 'search', ref: searchInputRef, className: 'dsa-rail-search-input',
                'data-rail-search-input': 'true', value: query,
                'aria-label': '搜索任务与交付', placeholder: '搜索任务与交付',
                onChange: event => setQuery(event.target.value),
                onKeyDown: event => {
                  if (event.key !== 'Escape') return
                  event.stopPropagation?.()
                  event.preventDefault?.()
                  closeSearch()
                },
              }),
              h('button', {
                type: 'button', className: 'dsa-iconbtn', title: '退出搜索', 'aria-label': '退出搜索',
                onClick: closeSearch,
              }, h(Icon, { of: 'close', size: 14 })))
          : h(ReactFragment, null,
              h('button', {
                type: 'button', className: 'dsa-iconbtn', title: '搜索任务与交付', 'aria-label': '搜索任务与交付',
                'data-rail-search': 'true', onClick: openSearch,
              }, h(Icon, { of: 'search', size: 17 })),
              h('h2', null, '超级智能体的工作台')))
      return h('aside', {
        id: 'dsa-workbench', ref: railRef, className: 'dsa-workbench', role: 'region',
        'aria-label': '超级智能体右侧栏', 'data-sidebar-right-panel': 'true', 'data-sidebar-right-open': 'true',
        'data-selected-task': model.selectedGoalId ?? undefined,
        'data-selected-artifact': selectedSession?.artifactId ?? undefined,
      },
      preview
        ? h('section', { className: 'dsa-session-preview session-preview', 'data-session-preview-root': 'true',
          'data-session-id': preview.sessionId, 'data-session-title': preview.title, 'aria-label': '会话预览' },
          head,
          h('div', { className: 'dsa-preview-messages' },
            h(Transcript, { model: { ...model, messages: preview.messages, typing: false }, preview: true, showReadReceipt: false })),
          h('footer', { className: 'dsa-preview-footer' },
            h('button', {
              type: 'button', className: 'dsa-open-session open-session', id: 'openSession',
              'data-action': 'open-session', 'data-open-session': preview.sessionId,
              onClick: () => props.onOpenSession(preview.sessionId),
            }, '打开会话')))
        : h(ReactFragment, null,
            head,
            h('div', { className: 'dsa-side-body', 'data-rail-search-mode': searchOpen ? 'true' : undefined },
              searchOpen
                ? h(TaskList, {
                    model, hidden: false, autoOpen: false,
                    search: query, onSearch: setQuery, hideSearch: true,
                    onOpen: props.onOpen, onGoal: props.onGoal, onReply: props.onReply,
                    onRecord: props.onRecord, onInbox: props.onInbox,
                    onGoalAction: props.onGoalAction, onArtifact: props.onArtifact,
                    onBind: props.onBind, onUnbind: props.onUnbind,
                  })
                : !tasks.length && !artifacts.length
                  ? h('div', { className: 'dsa-workbench-empty', role: 'status' }, '暂无最近任务或产物')
                  : h(ReactFragment, null,
                    childSessions.length ? h('section', { className: 'dsa-side-section', 'aria-label': '子会话' },
                      h('h3', null, '子会话'),
                      h('div', { className: 'dsa-recent-list' }, childSessions.map(session => {
                        const status = friendlyStatus(session.status)
                        return h('button', {
                          key: session.childId, type: 'button', className: 'dsa-recent-item recent-item',
                          'data-child-session': session.childId,
                          'data-session-id': session.childId,
                          'data-session-title': session.title,
                          'aria-label': `${status}，${session.title}`,
                          onClick: () => props.onOpenChild?.(session.childId, session.parentId, session.mode),
                        }, h('span', { className: 'dsa-recent-status', 'aria-hidden': true },
                            StateDot ? h(StateDot, { state: statusDot(false, session.status), size: 8 })
                              : h('span', { className: 'dsa-status-dot', 'data-status': session.status })),
                          h('span', { className: 'dsa-recent-title' }, session.title),
                          h('span', { className: 'dsa-recent-tail', 'aria-hidden': true }))
                      }))) : tasks.length ? h('section', { className: 'dsa-side-section', 'aria-label': '最近任务' },
                      h('h3', null, '最近任务'),
                      h('div', { className: 'dsa-recent-list' }, visibleTasks.map(task => {
                        const sessionId = task.ownerSessionId ?? task.parentSessionId ?? task.sessionId
                        const title = recentTaskTitle(model, task)
                        const status = friendlyStatus(task.status)
                        return h('button', {
                          key: task.id, type: 'button', className: 'dsa-recent-item recent-item', disabled: !sessionId,
                          'data-recent-task': task.id, 'data-session-card': 'true', 'data-preview-session': sessionId,
                          'data-session-id': sessionId, 'data-session-title': title,
                          'data-current': task.id === model.selectedGoalId ? 'true' : undefined,
                          'aria-current': task.id === model.selectedGoalId ? 'page' : undefined,
                          'aria-label': `${status}，${title}`,
                          onClick: () => select({ sessionId, title, taskId: task.id }),
                        }, h('span', { className: 'dsa-recent-status', 'aria-hidden': true },
                            StateDot ? h(StateDot, { state: statusDot(false, task.status), size: 8 })
                              : h('span', { className: 'dsa-status-dot', 'data-status': task.status })),
                          h('span', { className: 'dsa-recent-title' }, title),
                          h('span', { className: 'dsa-recent-tail', 'aria-hidden': true }))
                      }))) : null,
                    artifacts.length ? h('section', { className: 'dsa-side-section', 'aria-label': '工作产物' },
                      h('h3', null, '工作产物'),
                      h('div', { className: 'dsa-artifact-list' }, visibleArtifacts.map(item => {
                        const run = runMap.get(item.runId ?? item.taskId)
                        const sessionId = item.ownerSessionId ?? run?.ownerSessionId ?? run?.parentSessionId ?? run?.sessionId
                        const fileName = artifactFileName(item)
                        const title = sessionId ? sessionTitle(model, sessionId) : fileName
                        return h('button', {
                          key: item.id ?? `${item.runId}:${item.href}`, type: 'button', className: 'dsa-artifact-item artifact-item',
                          disabled: !sessionId,
                          'data-artifact': item.id ?? item.href, 'data-session-card': 'true', 'data-preview-session': sessionId,
                          'data-session-id': sessionId, 'data-session-title': title,
                          onClick: () => select({ sessionId, title, taskId: run?.id, artifactId: item.id ?? item.href, artifact: item }),
                        }, h('span', { className: 'dsa-artifact-file-icon', 'aria-hidden': true },
                          FileTypeIcon ? h(FileTypeIcon, { path: item.href ?? item.path ?? fileName, size: 16 }) : null),
                          h('span', { className: 'dsa-artifact-name', title: fileName }, fileName))
                      }))) : null,
                    canExpand ? h('button', {
                      type: 'button', className: 'dsa-rail-expand', 'aria-expanded': expanded,
                      onClick: () => setExpanded(value => !value),
                    }, expanded ? '收起' : '展开全部') : null))))
    }

    const SELECTION_PREFIX = 'dsh-superagent:selection:'
    const DEFAULT_SELECTION_SESSION = 'default'
    const selectionSessionId = sessionId => sessionId ?? DEFAULT_SELECTION_SESSION
    const selectionKey = sessionId => `${SELECTION_PREFIX}${selectionSessionId(sessionId)}`
    function rememberSelection(sessionId, taskId, { kind = null, owner = null } = {}) {
      if (!taskId || typeof globalThis.sessionStorage?.setItem !== 'function') return
      try {
        globalThis.sessionStorage.setItem(selectionKey(sessionId), JSON.stringify({ kind, id: String(taskId), owner: owner ?? null }))
      } catch { /* storage is optional */ }
    }
    function recallSelection(sessionId) {
      if (typeof globalThis.sessionStorage?.getItem !== 'function') return null
      try {
        const raw = globalThis.sessionStorage.getItem(selectionKey(sessionId))
        if (!raw) return null
        let saved
        try { saved = JSON.parse(raw) } catch { return { kind: null, id: raw, owner: null } }
        if (typeof saved === 'string') return { kind: null, id: saved, owner: null }
        if (!saved || typeof saved !== 'object' || !saved.id) return null
        return { kind: saved.kind === 'goal' || saved.kind === 'run' ? saved.kind : null,
          id: String(saved.id), owner: saved.owner ?? null }
      } catch { return null }
    }
    async function restoreSelection({ sessionId, workbench, openTask, openRun }) {
      const saved = recallSelection(sessionId)
      if (!saved) return false
      const goals = Array.isArray(workbench?.goals) ? workbench.goals : []
      const runs = Array.isArray(workbench?.runs) ? workbench.runs : []
      if (saved.kind === 'run') {
        const run = runs.find(item => item.id === saved.id)
        if (run) {
          await openRun({ runId: run.id, owner: saved.owner ?? run.parentSessionId ?? run.ownerSessionId })
          return true
        }
        // An unknown id needs the same query path as a legacy selection; a
        // failed query must leave the stored record available for a retry.
        await openTask({ taskId: saved.id })
        return true
      }
      const goal = goals.find(item => item.id === saved.id)
      const run = runs.find(item => item.id === saved.id)
      if (goal || saved.kind === 'goal') {
        await openTask({ taskId: saved.id })
        return true
      }
      if (run) {
        await openRun({ runId: run.id, owner: saved.owner ?? run.parentSessionId ?? run.ownerSessionId })
        return true
      }
      await openTask({ taskId: saved.id })
      return true
    }
    function forgetSelection(sessionId) {
      if (typeof globalThis.sessionStorage?.removeItem !== 'function') return
      try { globalThis.sessionStorage.removeItem(selectionKey(sessionId)) } catch { /* storage is optional */ }
    }
    function isElementVisible(node) {
      if (node?.isConnected === false) return false
      const rects = node?.getClientRects?.()
      if (rects && !rects.length) return false
      if (typeof node?.getBoundingClientRect !== 'function') return true
      const rect = node.getBoundingClientRect()
      if (!rect || (!rect.width && !rect.height)) return false
      const ownerDocument = node.ownerDocument ?? globalThis.document
      const view = ownerDocument?.defaultView ?? globalThis.window
      const width = view?.innerWidth ?? ownerDocument?.documentElement?.clientWidth
      const height = view?.innerHeight ?? ownerDocument?.documentElement?.clientHeight
      if (Number.isFinite(width) && Number.isFinite(height)) {
        if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= width || rect.top >= height) return false
      }
      const style = view?.getComputedStyle?.(node)
      return style?.display !== 'none' && style?.visibility !== 'hidden'
    }
    function drawerFocusableElements(drawer) {
      return [...drawer.querySelectorAll('button:not([disabled]),[href],summary,input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
        .filter(isElementVisible)
    }
    function trapDrawerFocus(event, drawer) {
      if (event.key !== 'Tab') return false
      const items = drawerFocusableElements(drawer)
      if (!items.length) return false
      const first = items[0]
      const last = items[items.length - 1]
      const active = drawer.ownerDocument?.activeElement ?? globalThis.document?.activeElement
      if (!drawer.contains(active)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus?.()
      } else if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus?.()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus?.()
      } else return false
      return true
    }
    const FOCUS_ATTRIBUTES = ['class', 'data-task-id', 'data-run-id', 'data-worker-id', 'data-artifact-href',
      'data-dispatch-id', 'data-receipt-id', 'id', 'aria-label']
    function focusTriggerAttributes(node) {
      const attributes = {}
      for (const name of FOCUS_ATTRIBUTES) {
        const value = node?.getAttribute?.(name)
        if (value) attributes[name] = value
      }
      return attributes
    }
    function canRestoreFocus(node, requireVisible = false) {
      const ownerDocument = node?.ownerDocument ?? globalThis.document
      return Boolean(node?.focus) && node !== ownerDocument?.body && node.isConnected !== false
        && (typeof node.getClientRects !== 'function' || node.getClientRects().length > 0)
        && (!requireVisible || isElementVisible(node))
    }
    function topVisibleDialog(root) {
      return [...(root?.querySelectorAll?.('[role="dialog"]') ?? [])]
        .filter(node => (node.getAttribute?.('role') ?? node.props?.role) === 'dialog' && isElementVisible(node))
        .at(-1) ?? null
    }
    function resolveDrawerTrigger(trigger, root, requireVisible = false) {
      if (canRestoreFocus(trigger, requireVisible)) return trigger
      if (canRestoreFocus(trigger?.element, requireVisible)) return trigger.element
      const attributes = trigger?.attributes ?? focusTriggerAttributes(trigger)
      const fallbackAttributes = trigger?.fallbackAttributes ?? {}
      if (!Object.keys(attributes).length && !Object.keys(fallbackAttributes).length) return null
      const candidates = root?.querySelectorAll?.('button:not([disabled]),[href],summary,input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])') ?? []
      const visible = [...candidates].filter(node => canRestoreFocus(node, requireVisible))
      const exact = Object.keys(attributes).length
        ? visible.find(node => Object.entries(attributes).every(([name, value]) => node.getAttribute?.(name) === value))
        : null
      return exact ?? (Object.keys(fallbackAttributes).length
        ? visible.find(node => Object.entries(fallbackAttributes).every(([name, value]) => node.getAttribute?.(name) === value))
        : null) ?? null
    }
    function restoreDrawerFocus(trigger, root, fallback = null) {
      const ownerDocument = root?.ownerDocument ?? globalThis.document
      const active = ownerDocument?.activeElement ?? null
      const dialog = topVisibleDialog(root)
      const target = resolveDrawerTrigger(trigger, root, Boolean(dialog))
      if (dialog) {
        if (target && dialog.contains(target)) {
          target.focus?.({ preventScroll: true })
          return target
        }
        if (dialog.contains(active) && isElementVisible(active)) return active
        const first = drawerFocusableElements(dialog)[0]
        const contained = first ?? (canRestoreFocus(dialog) ? dialog : root)
        contained?.focus?.({ preventScroll: true })
        return contained
      }
      const restored = target ?? (canRestoreFocus(fallback) ? fallback : root)
      restored?.focus?.({ preventScroll: true })
      return restored
    }

    function workbenchWithRun(model, run) {
      const runs = Array.isArray(model.workbench?.runs) ? model.workbench.runs : []
      return {
        ...(model.workbench ?? { sessionId: model.sessionId, goals: [], inbox: [] }),
        runs: [run, ...runs.filter(item => item.id !== run.id)],
      }
    }

    function latestTaskField(left, right) {
      if (right === undefined || right === null) return left
      if (left === undefined || left === null) return right
      return timeValue(right) > timeValue(left) ? right : left
    }

    function newestTaskRecord(previous, next) {
      if (!previous) return next
      const newer = timeValue(next.updatedAt, next.finishedAt, next.createdAt)
        >= timeValue(previous.updatedAt, previous.finishedAt, previous.createdAt) ? next : previous
      return {
        ...previous, ...newer,
        updatedAt: latestTaskField(previous.updatedAt, next.updatedAt),
        finishedAt: latestTaskField(previous.finishedAt, next.finishedAt),
      }
    }

    function taskRecordMap(...lists) {
      const records = new Map()
      for (const list of lists) {
        for (const item of list) {
          if (!item?.id) continue
          records.set(item.id, newestTaskRecord(records.get(item.id), item))
        }
      }
      return records
    }

    /** Goals own their phase runs; never render the same work as two tasks. */
    function workspaceTasks(goals = [], runs = []) {
      const goalMap = taskRecordMap(goals)
      const phaseRunIds = new Set([...goalMap.values()].flatMap(goal => (goal.phases ?? []).map(phase => phase.runId).filter(Boolean)))
      const result = [...goalMap.values()]
      for (const run of taskRecordMap(runs).values()) {
        if (goalMap.has(run.id) || goalMap.has(run.goalId)
          || (run.origin?.kind === 'long-goal' && goalMap.has(run.origin.goalId))
          || phaseRunIds.has(run.id)) continue
        result.push(run)
      }
      return result
    }

    function workbenchTasks(model = {}) {
      const goals = [...listOf(model.goals), ...listOf(model.workbench?.goals)]
      const runs = [...listOf(model.tasks), ...listOf(model.runs),
        ...listOf(model.workbench?.tasks), ...listOf(model.workbench?.runs)]
      return workspaceTasks(goals, runs)
    }

    function actionableAttention(task) {
      return (task?.attention ?? []).filter(item => !item.resolvedAt && !item.answeredAt && !item.retiredAt
        && String(item.question ?? item.summary ?? '').trim())
    }

    function goalPendingEntries(goal, inbox = []) {
      const entries = (goal?.decisions ?? []).filter(item => !item.answer && !item.answeredAt && !item.retiredAt).map(item => ({
        id: `goal:${goal.id}:${item.id}`, kind: 'decision', goalId: goal.id,
        sessionId: goal.ownerSessionId ?? goal.parentSessionId, item,
      }))
      const seen = new Set(entries.map(entry => entry.item.id))
      for (const entry of inbox) {
        if (entry.goalId !== goal?.id || entry.kind !== 'decision' || entry.resolvedAt || entry.answeredAt) continue
        if (seen.has(entry.item?.id)) continue
        seen.add(entry.item?.id)
        entries.push(entry)
      }
      return entries
    }

    function findRunReview(run, model) {
      const attention = actionableAttention(run)
      const direct = attention.find(item => (item.options ?? []).includes('accept') || (item.options ?? []).includes('retry'))
      if (direct) return { item: direct, options: direct.options ?? [], goalId: null, sessionId: run.parentSessionId ?? run.ownerSessionId, runAttention: true }
      const linked = (model?.workbench?.inbox ?? []).find(entry => entry.kind === 'decision'
        && !entry.resolvedAt && !entry.answeredAt
        && (entry.item?.source?.runId === run.id || (entry.runId && entry.runId === run.id)))
      if (linked) return { item: linked.item, options: linked.item?.options ?? [], goalId: linked.goalId, sessionId: linked.sessionId }
      const goals = model?.workbench?.goals ?? model?.goals ?? []
      const goal = goals.find(item => item.id === run.goalId
        || (item.phases ?? []).some(phase => phase.runId === run.id))
      if (!goal) return null
      const phaseId = run.phaseId ?? goal.phases?.[Number.isInteger(run.phaseIndex) ? run.phaseIndex : -1]?.id
      const decision = (goal.decisions ?? []).find(item => !item.answer && !item.answeredAt && !item.retiredAt
        && ((item.options ?? []).includes('accept') || (item.options ?? []).includes('retry'))
        && (!item.source?.runId || item.source.runId === run.id)
        && (!item.phaseId || !phaseId || item.phaseId === phaseId))
      return decision ? { item: decision, options: decision.options ?? [], goalId: goal.id, sessionId: goal.ownerSessionId ?? run.parentSessionId } : null
    }

    function pendingInboxIds(model) {
      const ids = new Set()
      for (const entry of model?.workbench?.inbox ?? []) {
        if (entry.resolvedAt || entry.answeredAt) continue
        for (const id of [entry.goalId, entry.runId, entry.taskId, entry.item?.source?.runId, entry.item?.source?.goalId]) {
          if (id) ids.add(id)
        }
      }
      return ids
    }

    function taskRank(task, pendingIds) {
      if (pendingIds?.has(task.id) || task.status === 'needs-decision' || actionableAttention(task).length) return 0
      if (ACTIVE_RUN.has(task.status)) return 1
      return 2
    }

    function TaskList({ model, onOpen, onGoal, onGoalAction, onReply, onArtifact, onRecord, onBind, onUnbind, onInbox, hidden, autoOpenRef, autoOpen = true, search: searchProp, onSearch, hideSearch = false }) {
      const [localSearch, setLocalSearch] = react.useState('')
      const [results, setResults] = react.useState(null)
      const search = searchProp !== undefined ? searchProp : localSearch
      const setSearch = onSearch ?? setLocalSearch
      const query = search.trim()
      react.useEffect(() => {
        if (!query) return undefined
        let alive = true
        const timer = setTimeout(async () => {
          try {
            const [data, artifactData] = await Promise.all([
              call(`/workbench?scope=global&q=${encodeURIComponent(query)}`),
              call(`/artifacts?${artifactQuery({ q: query })}`).catch(() => ({ artifacts: [] })),
            ])
            if (alive) setResults({ query, data, artifacts: Array.isArray(artifactData?.artifacts) ? artifactData.artifacts : [] })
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
      const pendingIds = pendingInboxIds(model)
      const inbox = bench?.inbox ?? []
      const nameFor = task => source[task.ownerSessionId ?? task.parentSessionId]?.name
      const cwdFor = task => source[task.ownerSessionId ?? task.parentSessionId]?.cwd ?? null
      const tasks = workspaceTasks([...goals.values()], [...runs.values()])
      const orphanPending = inbox.filter(entry => {
        if (entry.resolvedAt || entry.answeredAt) return false
        const ids = [entry.goalId, entry.runId, entry.taskId, entry.item?.source?.runId, entry.item?.source?.goalId].filter(Boolean)
        return !ids.some(id => tasks.some(task => task.id === id))
      })
      tasks.sort((left, right) => taskRank(left, pendingIds) - taskRank(right, pendingIds)
        || (Date.parse(right.createdAt) || 0) - (Date.parse(left.createdAt) || 0))
      const autoCandidate = tasks.length === 1 ? tasks[0] : tasks.find(task => taskRank(task, pendingIds) < 2)
      const autoKey = autoCandidate ? `${tasks.length === 1 ? 'single' : 'attention'}:${autoCandidate.id}` : ''
      const autoState = autoOpenRef
        ? (autoOpenRef.current ??= { handled: new Set(), collapsed: new Set() })
        : { handled: new Set(), collapsed: new Set() }
      react.useEffect(() => {
        if (!autoOpen || query || model.detail || model.detailBusy || model.detailTarget || model.workerSession || model.preview
          || recallSelection(model.sessionId)) return undefined
        if (!autoCandidate || autoState.collapsed.has(autoCandidate.id)) return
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
      const renderTask = task => goals.has(task.id)
        ? h(GoalCard, {
          key: task.id, goal: task, project: nameFor(task), projectCwd: cwdFor(task), model, runs,
          pendingDecisions: goalPendingEntries(task, bench?.inbox ?? []),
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
          h(TaskLinks, { run: task, onReply, onArtifact }))
      const groups = [
        { label: '待我处理', items: tasks.filter(task => taskRank(task, pendingIds) === 0) },
        { label: '后台运行', items: tasks.filter(task => taskRank(task, pendingIds) === 1) },
        { label: '全部任务', items: tasks.filter(task => taskRank(task, pendingIds) === 2 && task.status !== 'paused') },
      ]
      const ungrouped = tasks.filter(task => task.status === 'paused')
      const currentTask = tasks.find(task => task.id === model.selectedGoalId) ?? tasks.find(task => task.id === model.detail?.id) ?? tasks[0]
      const recentArtifacts = [...runs.values()].flatMap(run => artifactsOf(run).map(item => ({ ...item, run })))
        .sort((left, right) => (Date.parse(right.run.finishedAt ?? right.run.createdAt) || 0) - (Date.parse(left.run.finishedAt ?? left.run.createdAt) || 0))
        .slice(0, 4)
      const searchArtifacts = query ? result?.artifacts ?? [] : []
      const overview = !query && currentTask ? h('section', { className: 'dsa-workbench-overview', 'aria-label': '当前任务' },
        h('div', { className: 'dsa-overview-current' },
          h('div', { className: 'dsa-overview-status' }, h(TaskStatus, { task: currentTask })),
          h('button', { type: 'button', className: 'dsa-overview-task', onClick: () => goals.has(currentTask.id) ? onGoal(currentTask.id) : onOpen(currentTask.id, currentTask.parentSessionId ?? currentTask.ownerSessionId) },
            h('span', { className: 'dsa-overview-task-title' }, cleanRunTitle(currentTask)),
            h('span', { className: 'dsa-overview-task-meta' },
              h('span', null, currentTask.phases?.length ? `${currentTask.phases.filter(phase => phase.status === 'completed').length}/${currentTask.phases.length} 阶段完成` : '查看任务详情'),
              h(Icon, { of: 'right', size: 13 }))))) : null
      const artifactSection = !query && recentArtifacts.length ? h('section', { className: 'dsa-workbench-artifacts', 'aria-label': '工作产物' },
        h('h3', null, '工作产物'),
        h('div', { className: 'dsa-file-list' }, recentArtifacts.map((item, index) => h(FileCard, {
          key: `${item.runId}:${item.href}:${index}`, item: { ...item, name: artifactDisplayName(item, item.run) },
          onClick: () => onArtifact(item.run, item),
        })))) : null
      return h('div', { className: 'dsa-workbench-scroll dsa-task-list', 'aria-label': '任务列表', hidden },
        overview,
        artifactSection,
        hideSearch ? null : h('input', {
          type: 'search', className: 'dsa-task-search dsa-answer-input', value: search,
          'aria-label': '搜索任务与交付', placeholder: '搜索任务与交付', onChange: event => setSearch(event.target.value),
        }),
        searchArtifacts.length ? h('section', { className: 'dsa-workbench-artifacts', 'aria-label': '产物搜索结果' },
          h('h3', null, '产物'),
          h('div', { className: 'dsa-file-list' }, searchArtifacts.map(item => h(FileCard, {
            key: item.id ?? `${item.runId}:${item.href ?? item.path}`,
            item: { ...item, name: artifactDisplayName(item, item) },
            onClick: () => onArtifact(runs.get(item.runId) ?? item, item),
          })))) : null,
        tasks.length === 0 && searchArtifacts.length === 0 ? h('div', { className: 'dsa-workbench-empty' },
          result?.error ?? (bench ? query ? '没有找到匹配的任务或产物' : '暂无任务' : '正在读取任务…')) : null,
        groups.map(group => group.items.length || (group.label === '待我处理' && orphanPending.length) ? h('section', {
          key: group.label, className: 'dsa-task-group', role: 'region', 'aria-label': group.label,
        }, h('h3', null, group.label), group.items.map(renderTask),
          group.label === '待我处理' ? orphanPending.map(entry => h('button', {
            key: entry.id, type: 'button', className: 'dsa-rowitem', onClick: () => onInbox?.(),
          }, h('span', { className: 'dsa-rowtitle' }, entry.title || entry.item?.question || '有一条待办需要处理'),
          h('span', { className: 'dsa-task-cta' }, '打开待办'))) : null) : null),
        ungrouped.length ? h('details', { className: 'dsa-task-group' },
          h('summary', null, '未分组'), ungrouped.map(renderTask)) : null)
    }

    function WorkspaceSuggestionCard({ suggestion, onUse }) {
      const project = suggestion?.project ?? suggestion
      const cwd = project?.cwd ?? project?.path
      if (!cwd) return null
      return h('section', { className: 'dsa-workspace-suggestion', 'aria-label': '工作区建议' },
        h('div', { className: 'dsa-workspace-suggestion-head' },
          h('strong', null, `推荐工作区：${project?.name ?? cwd}`)),
        h('p', null, suggestion?.reason ?? '根据当前任务，建议使用这个工作区。'),
        h('div', { className: 'dsa-workspace-suggestion-actions' },
          h('button', { type: 'button', className: 'dsa-chip', onClick: () => onUse({ cwd, name: project?.name }) }, '使用推荐')))
    }

    /** Artifacts are whatever the run report links to, same rule as the console page. */
    function artifactsOf(run) {
      const report = typeof run?.report === 'string' ? run.report : ''
      const found = (run.artifacts ?? []).filter(item => item?.href || item?.path).map(item => ({ ...item, runId: run.id }))
      const artifactHref = item => item.href ?? item.path ?? ''
      const pattern = /\[([^\]\n]{1,80})\]\(<?([^)>\n]+)>?\)/g
      let match = pattern.exec(report)
      while (match) {
        const href = match[2].trim()
        if (href && !/^[a-z][a-z0-9+.-]*:\/\//i.test(href) && !href.startsWith('#')) {
          if (!found.some(item => artifactHref(item) === href)) found.push({ name: match[1].trim(), href, runId: run.id })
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
          !targetAvailable ? h('option', { value: target, disabled: true }, '原工作子任务已停止，请重新选择') : null,
          workers.map(item => h('option', { key: item.index, value: String(item.index) }, item.title ?? `工作子任务 ${item.index}`))),
        h('input', { className: 'dsa-answer-input', placeholder: '补充这项任务的要求', value: text, onInput: event => setText(event.target.value) }),
        h('button', { type: 'submit', className: 'dsa-linkbtn', disabled: busy || !text.trim() || !targetAvailable }, '发送指令')) : null,
      receipts.map(entry => h('div', { key: entry.id, className: 'dsa-detail-label' },
        `${entry.text} · ${entry.targets
          ? entry.targets.map(item => `工作子任务 ${item.subtaskIndex} ${receiptLabels[item.status] ?? item.status}`).join('，')
          : receiptLabels[entry.status] ?? entry.status}`)))
    }

    function GoalDecision({ goal, item, onAction, busy, onOpen }) {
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
      const fullSummary = userFacingText(item.summary || (phaseLabel ? `${phaseLabel}需要你决定下一步。` : item.question), 240) || '需要你决定下一步'
      const summary = decisionLead(fullSummary)
      const technical = [detail, summary !== fullSummary ? fullSummary : null].filter(Boolean).join('\n\n') || null
      const detailAction = onOpen ? h('button', {
        type: 'button', className: 'dsa-linkbtn',
        onClick: () => onOpen(goal.id),
      }, '查看任务详情') : null
      return h('div', { className: 'dsa-attention-card' },
        h('div', { className: 'dsa-decision-summary' }, summary),
        item.impact ? h('div', { className: 'dsa-decision-impact' }, userFacingText(item.impact, 240)) : null,
        detailAction || actions.length ? h('div', { className: 'dsa-goal-actions' },
          actions.map(answer => h('button', {
            key: answer, type: 'button', className: 'dsa-linkbtn', disabled: busy,
            onClick: () => onAction(goal.id, 'answer', { decisionId: item.id, answer, note: note.trim() }),
          }, labels[answer] ?? '选择此项')),
          detailAction) : null,
        item.source?.options?.length ? h('div', { className: 'dsa-goal-actions' },
          item.source.options.map(option => h('button', {
            key: option, type: 'button', className: 'dsa-chip', disabled: busy,
            onClick: () => onAction(goal.id, 'answer', { decisionId: item.id, answer: 'answer', note: option }),
          }, option))) : null,
        options.includes('answer') ? h('div', { className: 'dsa-answer-row' },
          h('input', { className: 'dsa-answer-input', value: note, 'aria-label': '你的决定', placeholder: '写下你的回答', onInput: event => setNote(event.target.value) }),
          h('button', {
            type: 'button', className: 'dsa-linkbtn', disabled: busy || !note.trim(),
            onClick: () => onAction(goal.id, 'answer', { decisionId: item.id, answer: 'answer', note: note.trim() }),
          }, '提交回答')) : null,
        technical ? h('details', { className: 'dsa-decision-details' },
          h('summary', null, '技术详情'), h('pre', null, userFacingText(technical, 1200))) : null)
    }

    function TaskStatus({ task }) {
      const waiting = actionableAttention(task).length > 0
      const status = waiting ? 'waiting' : task.status
      return h('span', { className: 'dsa-status' },
        StateDot ? h(StateDot, { state: statusDot(waiting, task.status), size: 10 })
          : h('span', { className: 'dsa-rowdot', 'data-status': status }),
        waiting ? '需要处理' : friendlyStatus(status))
    }

    function taskNextStep(task) {
      if (actionableAttention(task).length || task.status === 'needs-decision') return { text: '下一步：处理待决事项', action: '去处理' }
      const explicit = runActionItems(task)[0]
      if (explicit) return { text: `下一步：${explicit.replace(/^下一步：/u, '')}`, action: '查看进度' }
      if (['failed', 'interrupted', 'budget-stopped'].includes(task.status)) return { text: '下一步：处理失败阶段', action: '去处理' }
      if (task.status === 'partial') return { text: '下一步：处理未完成的阶段', action: '去处理' }
      const current = (task.phases ?? []).find(phase => !['completed', 'cancelled', 'skipped'].includes(phase.status))
      if (current?.title) return { text: `下一步：${current.title}`, action: '查看进度' }
      if (task.status === 'completed') return { text: '下一步：验收交付文件', action: '查看交付' }
      return { text: '下一步：打开任务查看进度', action: '打开任务' }
    }

    function errorCode(value, fallback = 'ERROR') {
      const match = String(value ?? '').match(/\b(?:E[A-Z]{2,}|ERR_[A-Z0-9_]+|HTTP_[0-9]+|[45][0-9]{2})\b/u)
      return match?.[0] ?? fallback
    }

    function dedupeAttentionErrors(model, task) {
      const taskId = task?.id ?? model?.detail?.id ?? 'current'
      const found = []
      const add = entry => {
        if (!entry) return
        const code = errorCode(entry.technical, entry.code)
        const key = `${taskId}:${code}`
        if (found.some(item => item.key === key)) return
        found.push({ ...entry, key, taskId, code })
      }
      if (model?.sendError) add({
        kind: 'send',
        reason: model.sendError.message || '消息暂未确认处理',
        technical: model.sendError.technical || model.sendError.message || '',
        code: model.sendError.id || 'SEND',
        recovery: '重试',
      })
      if (task && !ACTIVE_RUN.has(task.status)) {
        for (const entry of runErrorEntries(task)) add({
          reason: conciseReason(entry.explanation?.what || entry.explanation?.summary || entry.raw) || '这次运行暂时无法完成',
          technical: entry.raw || entry.explanation?.detail || '',
          code: errorCode(entry.raw, 'RUN'),
          recovery: '重新检查',
        })
      }
      return found
    }

    function currentTaskSnapshot(model) {
      const focused = model.focusedBench ?? {}
      const bench = model.workbench ?? {}
      const goals = [...new Map([...(focused.goals ?? []), ...(bench.goals ?? [])].map(goal => [goal.id, goal])).values()]
      const runs = [...new Map([...(focused.runs ?? []), ...(bench.runs ?? [])].map(run => [run.id, run])).values()]
      const pendingIds = pendingInboxIds(model)
      const tasks = workspaceTasks(goals, runs).sort((left, right) => taskRank(left, pendingIds) - taskRank(right, pendingIds)
        || (Date.parse(right.updatedAt ?? right.createdAt) || 0) - (Date.parse(left.updatedAt ?? left.createdAt) || 0))
      const selectedId = model.selectedGoalId ?? model.detail?.id ?? model.detailTarget?.runId ?? null
      let task = tasks.find(item => item.id === selectedId) ?? tasks[0] ?? null
      let goal = task ? goals.find(item => item.id === task.id) ?? null : null
      if (!goal && task) goal = goals.find(item => item.id === task.goalId
        || (item.phases ?? []).some(phase => phase.runId === task.id)) ?? null
      if (goal && selectedId && goal.id !== selectedId && tasks.some(item => item.id === selectedId)) task = tasks.find(item => item.id === selectedId)
      const phaseRunIds = new Set((goal?.phases ?? []).map(phase => phase.runId).filter(Boolean))
      const taskRuns = goal
        ? runs.filter(run => run.id === goal.id || run.goalId === goal.id || phaseRunIds.has(run.id)
          || run.origin?.goalId === goal.id)
        : task ? runs.filter(run => run.id === task.id) : []
      const orderedRuns = [...taskRuns].sort((left, right) => {
        if (left.id === model.detail?.id) return -1
        if (right.id === model.detail?.id) return 1
        return (Date.parse(right.finishedAt ?? right.updatedAt ?? right.createdAt) || 0)
          - (Date.parse(left.finishedAt ?? left.updatedAt ?? left.createdAt) || 0)
      })
      const run = orderedRuns.find(item => item.id === model.detail?.id)
        ?? orderedRuns.find(item => item.id === task?.id)
        ?? orderedRuns[0] ?? null
      const decisionEntry = goal ? goalPendingEntries(goal, bench.inbox ?? [])[0] ?? null : null
      const review = run ? findRunReview(run, model) : null
      const attention = run ? actionableAttention(run)[0] ?? null : actionableAttention(task)[0] ?? null
      const item = decisionEntry?.item ?? review?.item ?? attention ?? null
      const options = Array.isArray(item?.options) ? item.options : []
      const sourceOptions = Array.isArray(item?.source?.options) ? item.source.options : []
      const errors = dedupeAttentionErrors(model, task ?? run)
      const error = errors[0] ?? null
      const needsAttention = Boolean(item || error || task?.status === 'needs-decision')
      let status = '无需处理'
      let tone = 'success'
      if (error) { status = '需要重试'; tone = 'error' }
      else if (needsAttention) { status = '需要你处理'; tone = 'attention' }
      else if (ACTIVE_RUN.has(task?.status) || model.typing) { status = '无需处理 · 执行中'; tone = 'success' }
      else if (task?.status === 'completed') { status = '无需处理 · 已完成'; tone = 'success' }
      let question = ''
      if (error) question = error.reason
      else if (item?.kind === 'phase-exhausted') question = '自动重试未通过验收，需要你选择下一步。'
      else if (item) question = userFacingText(item.summary || item.question, 180)
        .replace(/阶段\s*[wp]\d+/giu, '当前步骤').replace(/\b[wp]\d+\b/giu, '')
      else if (needsAttention) question = '需要你确认下一步。'
      let nextStep = '等待任务开始。'
      if (error) nextStep = '重试不会重复创建任务。'
      else if (item) nextStep = '确认后继续执行。'
      else if (ACTIVE_RUN.has(task?.status) || model.typing) {
        nextStep = run || task
          ? userFacingText(runActionItems(run ?? task)[0] || '正在执行，有结果会通知你。', 120)
          : '正在执行，有结果会通知你。'
      } else if (task?.status === 'completed') nextStep = '查看最近产物并完成验收。'
      else if (['failed', 'partial', 'interrupted', 'budget-stopped'].includes(task?.status)) nextStep = '查看原因并重试。'
      let action = null
      if (error) action = { type: 'sendRetry', label: '重试' }
      else if (item) {
        const preferred = ['accept', 'retry', 'continue', 'skip', 'answer'].find(value => options.includes(value))
        const goalId = goal?.id ?? review?.goalId ?? null
        const owner = decisionEntry?.sessionId ?? review?.sessionId ?? null
        const runAttention = Boolean(review?.runAttention || (!goalId && attention))
        if (preferred === 'answer' && sourceOptions.length) {
          action = runAttention
            ? { type: 'answer', runId: run?.id ?? task?.id, attentionId: item.id, answer: 'answer', note: sourceOptions[0], label: sourceOptions[0] }
            : { type: 'goalAnswer', goalId, owner, decisionId: item.id, answer: 'answer', note: sourceOptions[0], label: sourceOptions[0] }
        } else if (preferred === 'answer') {
          action = { type: 'reply', run: run ?? task, label: '回复任务' }
        } else if (preferred) {
          const labels = { accept: '接受并继续', retry: '重试并继续', continue: '确认并继续', skip: '跳过并继续' }
          action = runAttention
            ? { type: 'answer', runId: run?.id ?? task?.id, attentionId: item.id, answer: preferred, note: '', label: labels[preferred] }
            : { type: 'goalAnswer', goalId, owner, decisionId: item.id, answer: preferred, note: '', label: labels[preferred] }
        }
      }
      if (!action && task) {
        action = { type: 'detail', label: ACTIVE_RUN.has(task.status) ? '查看进度'
          : task.status === 'completed' ? '查看验收' : '重新检查' }
      }
      const artifacts = orderedRuns.flatMap(candidate => artifactsOf(candidate).map(item => ({ ...item, run: candidate })))
        .sort((left, right) => (Date.parse(right.run.finishedAt ?? right.run.createdAt) || 0)
          - (Date.parse(left.run.finishedAt ?? left.run.createdAt) || 0))
      const latestArtifact = artifacts[0] ?? null
      const checks = run?.acceptance?.checks ?? goal?.goalMode?.rounds?.at(-1)?.checks ?? []
      const failedCheck = checks.find(check => check.ok === false)
      const acceptance = checks.length
        ? failedCheck ? `验收未通过：${userFacingText(failedCheck.text, 72)}`
          : checks.every(check => check.ok === true) ? '验收已通过。' : '验收进行中。'
        : runSummary(run ?? task ?? {}) || (latestArtifact ? '最近产物已生成，等待验收。' : '')
      return {
        task, goal, run, item, options, sourceOptions, error, errors, needsAttention, status, tone,
        question, nextStep, action, latestArtifact, acceptance,
        title: task ? cleanRunTitle(task) : PANEL_LABEL,
      }
    }

    function DecisionSummary({ model, onGoalAction, onAnswer, onReply, onDetail, onArtifact, onTechnical, onSendRetry }) {
      // Send recovery has one inline authority above the composer. More keeps
      // the task summary instead of duplicating that transient send failure.
      const snapshot = currentTaskSnapshot({ ...model, sendError: null })
      const activate = () => {
        const action = snapshot.action
        if (!action) return
        if (action.type === 'goalAnswer') return onGoalAction?.(action.goalId, 'answer', {
          decisionId: action.decisionId, answer: action.answer, note: action.note,
        }, action.owner)
        if (action.type === 'answer') return onAnswer?.(action.runId, action.attentionId, action.answer, action.note, action.owner)
        if (action.type === 'reply') return onReply?.(action.run)
        if (action.type === 'detail') return onDetail?.()
        return undefined
      }
      const primary = snapshot.action
      const artifact = snapshot.latestArtifact
      return h('section', {
        id: 'decisionSummary', className: 'dsa-decision-panel', 'aria-label': '当前决策摘要',
        'aria-live': 'polite',
        'data-task-id': snapshot.task?.id ?? undefined,
        'data-needs-attention': snapshot.needsAttention ? 'true' : 'false',
      },
        h('div', { className: 'dsa-decision-head' }, h('span', null, '当前任务',
          snapshot.task ? h('strong', null, snapshot.title) : null),
          h('button', { type: 'button', onClick: onTechnical }, '技术详情')),
        h('div', { className: 'dsa-decision-copy' },
          h('div', { className: 'dsa-decision-status', 'data-tone': snapshot.tone },
            h('span', { className: 'dsa-decision-dot', 'aria-hidden': true }), h('span', null, snapshot.status)),
          snapshot.question ? h('h2', { className: 'dsa-decision-question' }, snapshot.question) : null,
          h('p', { className: 'dsa-decision-next' }, snapshot.nextStep)),
        primary ? h('button', {
          type: 'button', className: 'dsa-decision-primary', disabled: model.goalBusy === true,
          'data-tone': snapshot.error ? 'recovery' : undefined,
          onClick: () => { if (primary.type === 'sendRetry') onSendRetry?.(); else activate() },
        }, primary.label) : null,
        artifact || snapshot.acceptance ? h('div', { className: 'dsa-decision-artifact' },
          h('div', { className: 'dsa-decision-artifact-label' }, '最近产物 / 验收'),
          artifact ? h('button', {
            type: 'button', className: 'dsa-decision-artifact-name',
            onClick: () => onArtifact?.(artifact.run, artifact),
          }, artifactDisplayName(artifact, artifact.run)) : null,
          snapshot.acceptance ? h('div', { className: 'dsa-decision-artifact-summary' }, snapshot.acceptance) : null) : null,
        snapshot.task && primary?.type !== 'reply'
          ? h('button', { type: 'button', className: 'dsa-decision-detail-link', onClick: () => onReply?.(snapshot.task) }, '补充要求')
          : null,
        h('button', { type: 'button', className: 'dsa-decision-detail-link', onClick: onTechnical }, '阶段历史与原始 prompt'))
    }

    function TaskRow({ task, project, onClick, open, rowRef }) {
      const progress = task.phases?.length
        ? `${task.phases.filter(phase => phase.status === 'completed').length}/${task.phases.length}` : null
      const projectLabel = project && !/^[\x00-\x7f]+$/u.test(project) ? project : ''
      const next = taskNextStep(task)
      const badges = [
        task.pinned ? ['置顶', 'pinned'] : null,
        task.unread || actionableAttention(task).length ? ['未读', 'unread'] : null,
        ['failed', 'partial', 'interrupted'].includes(task.status) ? ['错误', 'error'] : null,
      ].filter(Boolean)
      return h('button', {
        type: 'button', className: 'dsa-rowitem dsa-task-row', ref: rowRef, title: cleanRunTitle(task),
        'data-task-id': task.id, 'aria-expanded': open, 'data-current': open, onClick,
      }, h('span', { className: 'dsa-task-label' },
        h('span', null, cleanRunTitle(task)),
        projectLabel ? h('span', { className: 'dsa-hint' }, projectLabel) : null,
        h('span', { className: 'dsa-task-next' }, next.text),
        h('span', { className: 'dsa-task-cta' }, next.action)),
      badges.length ? h('span', { className: 'dsa-task-badges' }, badges.map(([label, kind]) =>
        h('span', { key: kind, className: 'dsa-task-badge', 'data-kind': kind, 'aria-label': label }, label))) : null,
      task && progress && !TERMINAL.has(task.status) ? h('span', { className: 'dsa-rowtime', 'aria-label': `${progress} 个阶段已完成` }, progress) : null,
      h(TaskStatus, { task }), h(Icon, { of: open ? 'down' : 'right', size: 14 }))
    }

    function FileCard({ item, onClick }) {
      const name = artifactDisplayName(item, item)
      return h('button', {
        type: 'button', className: 'dsa-file-card', title: name, 'aria-label': `预览 ${name}`,
        'data-artifact-href': item.href ?? item.path ?? undefined, onClick,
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

    function GoalCard({ goal, project, projectCwd, model, runs, bindings, pendingDecisions = [], onOpen, onToggle, onAction, onReply, onArtifact, onRecord, onBind, onUnbind }) {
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
          setRecordHint('该任务属于其他工作区，当前会话无法记录别名或决定')
          return
        }
        setRecordHint('')
        onRecord?.(goal, kind)
      }
      return h('section', { 'aria-label': goal.goal },
        h(TaskRow, { task: goal, project, open, rowRef, onClick: () => onToggle(open ? null : goal.id) }),
        open ? h('div', { className: 'dsa-task-stages' },
          pendingDecisions.length ? h('section', { className: 'dsa-task-pending', 'aria-label': '待我处理' },
            pendingDecisions.map(entry => h(GoalDecision, {
              key: entry.id, goal, item: entry.item, busy: model.goalBusy,
              onAction: (goalId, action, body) => onAction(goalId, action, body, goal.ownerSessionId),
            }))) : null,
          showTaskReason ? h('div', { className: 'dsa-detail-label' }, taskReason) : null,
          goal.impact?.reReview?.length ? h('details', { className: 'dsa-workbench-section' },
            h('summary', null, `变更影响 · ${goal.impact.reReview.length} 项需要重审`),
            goal.impact.reReview.map(item => h('div', { key: item.phaseId, className: 'dsa-detail-label dsa-impact-row' },
              item.runId ? h('button', {
                type: 'button', className: 'dsa-linkbtn', 'data-run-id': item.runId,
                onClick: () => onOpen(item.runId, goal.ownerSessionId),
              }, item.title) : item.title, h('div', null, item.reason))),
            goal.impact.canContinue.length ? h('div', { className: 'dsa-detail-label dsa-impact-row' },
              `仍可使用：${goal.impact.canContinue.map(item => item.title).join('、')}`) : null) : null,
          h('details', { className: 'dsa-workbench-section' },
            h('summary', null, '历史决定、来源与别名'),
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
              h('summary', null, '任务操作'),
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
            h('summary', null, '产物操作'),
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
        .replace(/(阶段|工作子任务|任务)\s+(?=[\u4e00-\u9fff「])/gu, '$1')
        .replace(/\s+/g, ' ')
        .trim()
      return text.length > limit ? `${text.slice(0, limit).trim()}…` : text
    }

    function decisionLead(value) {
      const text = String(value ?? '').replace(/\s+/g, ' ').trim()
      const colon = text.indexOf('：')
      const after = colon >= 0 ? text.slice(colon + 1).trim() : ''
      let lead = ''
      if (colon >= 10 && colon <= 80 && after.length >= 24) {
        lead = text.slice(0, colon)
      } else {
        let depth = 0
        let cut = -1
        for (let index = 0; index < text.length; index += 1) {
          const ch = text[index]
          if (ch === '（' || ch === '(') depth += 1
          else if (ch === '）' || ch === ')') depth = Math.max(0, depth - 1)
          else if (depth === 0 && /[。！？]/u.test(ch)) { cut = index; break }
        }
        lead = cut >= 8 ? text.slice(0, cut + 1) : text
      }
      lead = lead.trim()
      if (lead && !/[。！？]$/u.test(lead)) lead += '。'
      return lead.length > 120 ? `${lead.slice(0, 120).trim()}…` : lead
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
      return text.length > 72 ? `${text.slice(0, 72).trim()}…` : text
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
      if (index < 0 || !phases.length) return null
      const completed = phases.filter(phase => phase.status === 'completed').length
      return `当前第 ${index + 1} 阶段，共 ${phases.length} 阶段；已完成 ${completed} 阶段`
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
      if (!run) return []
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

    function artifactFileName(item = {}) {
      const hrefName = String(item.href ?? item.path ?? '').split(/[\\/]/).pop() ?? ''
      const rawName = String(item.fileName ?? item.name ?? hrefName).trim()
      const promptLike = /Phase objective/i.test(rawName) || /[。！？!?]|请|不要|实际调用|操作：/u.test(rawName)
      return rawName && !promptLike ? rawName : hrefName || '交付文件'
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
      return `${base}交付文件`
    }

    function runErrorEntries(run) {
      const entries = []
      const add = (explanation, raw, label) => {
        const detail = String(raw ?? explanation?.detail ?? '').trim()
        const key = detail || String(explanation?.what ?? explanation?.title ?? label)
        if (!key || entries.some(entry => entry.key === key)) return
        entries.push({ key, explanation, raw: detail, label })
      }
      if (['failed', 'interrupted', 'partial', 'budget-stopped'].includes(run.status) || run.explanation) {
        add(run.explanation, run.explanation?.detail ?? run.error, '目标')
      }
      for (const task of run.subtasks ?? []) {
        if (run.status !== 'completed' && ['failed', 'blocked', 'unverified'].includes(task.status)) {
          add(task.explanation, task.error ?? task.explanation?.detail, task.title || '子任务')
        }
      }
      return entries
    }

    function RunErrorCard({ run, entries, onRetry }) {
      if (!entries.length) return null
      const raw = entries.map(entry => entry.raw).filter(Boolean).join('\n')
      const diagnostics = [raw, run.model ? `model: ${run.model}` : null, run.requestId ? `request-id: ${run.requestId}` : null]
        .filter(Boolean).join('\n')
      const modelFailure = /ECONNREFUSED|ECONNRESET|model|endpoint|fetch failed|api key|429|5\d\d/iu.test(raw)
      const plannerFailure = /planner|planning model|规划模型|规划失败/iu.test(raw)
      const sandboxFailure = /EPERM|EACCES|sandbox|spawn/iu.test(raw)
      const active = ACTIVE_RUN.has(run.status)
      const summary = plannerFailure ? '任务规划暂时失败，尚未创建新的执行任务；已保留当前进度。'
        : active
          ? (modelFailure ? '有子任务遇到模型接口问题，其他工作仍在继续。'
            : sandboxFailure ? '有子任务暂时无法启动，其他工作仍在继续。' : '有子任务需要处理，其他工作仍在继续。')
          : modelFailure ? '模型接口暂时不可用，这次运行未开始或未完成；已保留当前进度。'
            : sandboxFailure ? '执行环境没有启动，这次运行未完成；已保留当前进度。'
              : /^[\x00-\x7f]+$/u.test(String(entries[0]?.explanation?.what ?? '')) ? '这次运行暂时无法完成，已保留当前进度。'
                : entries[0]?.explanation?.what || '这次运行暂时无法完成，已保留当前进度。'
      return h('section', { className: 'dsa-error-card', role: 'alert', 'data-run-id': run.id },
        h('h3', null, summary),
        h('div', { className: 'dsa-error-actions' },
          h('button', { type: 'button', className: 'dsa-linkbtn', onClick: onRetry }, '重新检查')),
        h('details', { className: 'dsa-error-details' }, h('summary', null, '错误详情'),
          h('pre', null, diagnostics)))
    }

    function AcceptanceTable({ run, artifacts, checks, onAccept, onRetry, canAccept, canRetry, busy }) {
      if (!checks.length && !artifacts.length) return null
      const rows = checks.length ? checks : artifacts.map((item, index) => ({ id: `artifact-${index}`, text: item.name, ok: null }))
      return h('section', { className: 'dsa-run-section', 'aria-label': '验收' },
        h('table', { className: 'dsa-acceptance-table' },
          h('caption', null, '目标—产物—验收证据'),
          h('thead', null, h('tr', null, ['目标', '产物', '验收证据'].map(label => h('th', { key: label }, label)))),
          h('tbody', null, rows.map((check, index) => h('tr', { key: check.id ?? index },
            h('td', null, cleanRunTitle(run)),
            h('td', null, check.artifact || artifacts[index]?.name || artifacts[0]?.name || '交付文件'),
            h('td', null, `${check.ok === true ? '通过' : check.ok === false ? '未通过' : '待验收'}${check.detail ? ` · ${check.detail}` : ''}`,
              h('button', {
                type: 'button', className: 'dsa-linkbtn', disabled: busy || !canRetry,
                title: '重新执行本阶段，并保留其他阶段的进度', onClick: () => onRetry(check),
              }, '重试本阶段')))))),
        canRetry ? h('p', { className: 'dsa-acceptance-impact' }, '重试会重新执行本阶段，并保留其他阶段的进度。') : null,
        h('div', { className: 'dsa-acceptance-actions' },
          h('button', { type: 'button', className: 'dsa-linkbtn', disabled: busy || !canAccept, onClick: onAccept }, '接受整包')))
    }

    function WorkerDetail({ model, props }) {
      const run = model.detail
      const worker = model.workerSession
      const workerTask = (run?.subtasks ?? []).find(task => String(task.childId) === String(worker.id))
      const phaseId = workerTask?.phaseId
      const phase = (phaseId ? run?.phases?.find(item => item.id === phaseId)
        : run?.phases?.[Number.isInteger(run?.phaseIndex) ? run.phaseIndex : -1])
          ?? (run?.phaseTitle ? { title: run.phaseTitle } : null)
      return h('div', { className: 'dsa-workbench-scroll dsa-run-detail', 'aria-label': '后台对话详情', 'data-run-id': run.id },
        h('header', { className: 'dsa-run-detail-head', 'data-current': true },
          h('nav', { className: 'dsa-breadcrumb', 'aria-label': '面包屑' },
            h('span', null, '对话'), h('span', null, '目标'), h('span', null, run ? cleanRunTitle(run) : '当前任务'),
            phase ? h('span', null, phase.title || runPhaseLabel(run)) : null,
            h('span', null, worker.title || '后台对话'))),
        worker.transcript.messages.length ? h(Transcript, { model: worker.transcript })
          : h('div', { className: 'dsa-workbench-empty' }, '暂无会话记录'))
    }

    function RunDetail(props) {
      const { model } = props
      const run = model.detail
      if (!run) return null
      if (model.workerSession) return h(WorkerDetail, { model, props })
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
        run.subtasks?.length ? `${run.subtasks.length} 条子任务` : null,
        run.phases?.length > 1 ? `${run.phases.length} 个阶段` : null,
      ].filter(Boolean)
      const errors = runErrorEntries(run)
      const review = findRunReview(run, model)
      const reviewOptions = review?.options ?? []
      const canAccept = reviewOptions.includes('accept')
      const canRetry = reviewOptions.includes('retry')
      const acceptAnswer = (answer, check = null) => {
        const note = check ? `重试验收项：${check.text}` : ''
        if (!review) return false
        if (review.runAttention) return props.onAnswer(run.id, review.item.id, answer, note)
        return props.onGoalAction(review.goalId, 'answer', { decisionId: review.item.id, answer, note }, review.sessionId)
      }
      const currentPhase = run.phases?.[Number.isInteger(run.phaseIndex) ? run.phaseIndex : -1]
        ?? (run.phaseTitle ? { title: run.phaseTitle } : null)
      return h('div', { className: 'dsa-workbench-scroll dsa-run-detail', 'aria-label': '任务详情', 'data-run-id': run.id },
        h('header', { className: 'dsa-run-detail-head', 'data-current': true },
          h('nav', { className: 'dsa-breadcrumb', 'aria-label': '面包屑' },
            h('span', null, '对话'), h('span', null, '目标'), h('span', null, cleanRunTitle(run)),
            currentPhase ? h('span', null, currentPhase.title || runPhaseLabel(run)) : null,
            h('span', null, '当前阶段')),
          h('div', { className: 'dsa-run-detail-title' },
            h('div', { className: 'dsa-run-detail-meta' }, h(TaskStatus, { task: run }),
              phaseLabel ? h('span', null, phaseLabel) : null))),
        running || run.status === 'interrupted' ? h('div', { className: 'dsa-run-primary-actions' },
          h('button', { type: 'button', className: 'dsa-chip', onClick: () => props.onReply(run) }, '补充要求'),
          running ? h('details', { className: 'dsa-goal-more' },
            h('summary', null, '任务操作'),
            h('div', { className: 'dsa-goal-more-actions' },
              h('button', {
                type: 'button', className: 'dsa-linkbtn dsa-stop-task',
                disabled: model.detailBusy, onClick: () => props.onCancelRun(run.id),
              }, '停止任务'))) : null) : null,
        h(RunErrorCard, { run, entries: errors, onRetry: props.onRetryRun }),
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
        h(AcceptanceTable, {
          run, artifacts, checks: run.acceptance?.checks ?? [], canAccept, canRetry, busy: model.goalBusy,
          onAccept: () => acceptAnswer('accept'), onRetry: check => acceptAnswer('retry', check),
        }),
        run.phases?.length > 1 ? h('section', { className: 'dsa-run-section' },
          h('h3', null, '阶段'),
          h('ul', { className: 'dsa-run-action-list' }, run.phases.map((phase, index) => h('li', { key: phase.id ?? index },
            `${phase.title || `第 ${index + 1} 步`} · ${friendlyStatus(phase.status)}`)))) : null,
        artifacts.length ? h('section', { className: 'dsa-run-section' },
          h('h3', null, '交付文件'), h('div', { className: 'dsa-file-list' }, artifacts.map(item =>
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
            workers.length ? h('section', null, h('h4', null, '子任务'),
              workers.map(task => h('button', {
                key: task.childId, type: 'button', className: 'dsa-rowitem', 'data-worker-id': task.childId,
                onClick: () => props.onOpenWorker(run.id, task.childId),
              }, h('span', { className: 'dsa-rowtitle' }, task.title),
              h(TaskStatus, { task }), h(Icon, { of: 'right', size: 14 })))) : null,
            running || run.status === 'interrupted' || run.instructions?.length || run.followups?.length
              ? h('section', null, h('h4', null, '补充指令与回执'),
                h(InstructionForm, { key: run.id, run, onInstruct: props.onInstruct })) : null)))
    }

    function QuestionCard({ item, onAnswer, compact = false }) {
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
      return h('div', { className: compact ? 'dsa-attention-card dsa-attention-compact' : 'dsa-attention-card' },
        compact ? null : h('div', { className: 'dsa-attention-title' }, item.source === 'plan' ? '计划确认' : '等你决定'),
        h('div', null, userFacingText(item.question, 300)),
        !compact && item.reason ? h('div', { className: 'dsa-attention-desc' }, userFacingText(item.reason, 300)) : null,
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

    function SessionHome({ onExample }) {
      return h('section', { className: 'dsa-chat-home', 'aria-label': '开始对话' },
        h('div', { className: 'dsa-home-greeting' },
          h('img', {
            className: 'dsa-home-mark', src: HOME_MARK, alt: '', width: 72, height: 72,
            draggable: false, 'aria-hidden': true,
          }),
          h('p', { className: 'dsa-home-hint' }, '把目标交给超级智能体，它会拆解并行执行并汇总结果。')),
        h('div', { className: 'dsa-home-actions' },
          h('button', {
            type: 'button', className: 'dsa-home-example', 'data-example': 'true',
            onClick: onExample, disabled: !onExample,
          }, '跑个示例看看'),
          h('span', { className: 'dsa-home-example-note' }, '真实跑一次：三路并行，不写文件')))
    }

    function SendRecovery({ error, onRetry }) {
      if (!error?.id) return null
      return h('div', {
        className: 'dsa-send-recovery', role: 'alert', 'data-message-id': error.id,
      }, h('span', { className: 'dsa-send-recovery-dot', 'aria-hidden': true }),
        h('div', { className: 'dsa-send-recovery-copy' },
          h('strong', null, error.message || '消息暂未确认处理'),
          h('span', null, error.hint || '重试不会重复创建任务。')),
        h('button', { type: 'button', className: 'dsa-linkbtn', onClick: onRetry }, '重试'))
    }

    function Seat({ model, dispatch, onOpenChild }) {
      const [homeVisible, setHomeVisible] = react.useState(true)
      const [railOpen, setRailOpen] = react.useState(false)
      const [selectedSession, setSelectedSession] = react.useState(null)
      const rootRef = react.useRef(null)
      const railReturnFocusRef = react.useRef(null)
      const workbenchTriggerRef = react.useRef(null)
      const composerApi = react.useRef(null)
      const activeMorePanel = model.more?.panel ?? null
      const drawerVisible = Boolean(activeMorePanel)
      const afterCommit = callback => setTimeout(callback, 0)
      const openRail = selection => {
        if (!railOpen) railReturnFocusRef.current = typeof document !== 'undefined' ? document.activeElement : null
        setRailOpen(true)
        setSelectedSession(selection ?? null)
      }
      const closeRail = () => {
        const trigger = railReturnFocusRef.current ?? workbenchTriggerRef.current
        railReturnFocusRef.current = null
        setRailOpen(false)
        setSelectedSession(null)
        afterCommit(() => restoreDrawerFocus(trigger, rootRef.current, workbenchTriggerRef.current))
      }
      const previewSession = selection => {
        if (!selection?.sessionId) return
        openRail(selection)
      }
      const openStandalone = async sessionId => {
        const opened = await dispatch({ type: 'openSession', sessionId })
        if (opened) {
          setSelectedSession(null)
          setRailOpen(false)
          setHomeVisible(true)
          railReturnFocusRef.current = null
        }
        return opened
      }
      const taskOwner = taskId => {
        const tasks = [...listOf(model.focusedBench?.goals), ...listOf(model.focusedBench?.runs),
          ...listOf(model.workbench?.goals), ...listOf(model.workbench?.runs),
          ...listOf(model.goals), ...listOf(model.runs)]
        const task = tasks.find(item => item.id === taskId)
        return task?.parentSessionId ?? task?.ownerSessionId ?? task?.sessionId ?? null
      }
      const openTaskTarget = (taskId, owner) => {
        const sessionId = owner ?? taskOwner(taskId)
        if (sessionId) return previewSession({ sessionId, title: sessionTitle(model, sessionId), taskId })
        return dispatch({ type: 'focusGoal', goalId: taskId })
      }
      // One send path for the composer and the first-run example: both must
      // leave Home for the Transcript and report the same failure state.
      const sendGoal = async text => {
        const opened = dispatch({ type: 'send', text })
        setHomeVisible(false)
        return opened
      }
      const replyRun = async (run, phase) => {
        await dispatch({ type: 'replyRun', run, phase })
        setTimeout(() => composerApi.current?.focus?.(), 0)
      }
      const recordFact = (task, kind) => {
        const command = kind === 'alias' ? `/别名 ${task.id} | ` : `/决定 ${task.id} | `
        afterCommit(() => composerApi.current?.insert(command))
        return true
      }
      const closeDrawer = () => {
        dispatch({ type: 'closeMore' })
        afterCommit(() => rootRef.current?.querySelector('.dsa-main')?.focus?.({ preventScroll: true }))
      }
      react.useEffect(() => {
        if (!drawerVisible || typeof document === 'undefined') return undefined
        const drawer = rootRef.current?.querySelector('.dsa-inspector-drawer')
        const background = ['.dsa-main', '.dsa-header', '.dsa-sidebar', '.dsa-side-rail']
          .map(selector => rootRef.current?.querySelector(selector)).filter(Boolean)
        background.forEach(node => node.setAttribute('inert', ''))
        if (drawer && !drawer.contains(document.activeElement)) {
          const first = drawerFocusableElements(drawer)[0]
          ;(first ?? drawer).focus?.({ preventScroll: true })
        }
        return () => background.forEach(node => node.removeAttribute('inert'))
      }, [drawerVisible, activeMorePanel])
      react.useEffect(() => {
        if (!railOpen || typeof document === 'undefined') return
        const rail = rootRef.current?.querySelector('.dsa-workbench')
        if (rail && !rail.contains(document.activeElement)) {
          const target = selectedSession ? rail.querySelector('[data-rail-back]') : drawerFocusableElements(rail)[0]
          ;(target ?? rail).focus?.({ preventScroll: true })
        }
      }, [railOpen, selectedSession?.taskId, selectedSession?.artifactId, selectedSession?.sessionId])
      const onKeyDown = event => {
        if (event.defaultPrevented) return
        const drawer = drawerVisible ? rootRef.current?.querySelector('.dsa-inspector-drawer') : null
        if (event.key === 'Tab' && drawer) {
          if (trapDrawerFocus(event, drawer)) return
          if (!drawerFocusableElements(drawer).length) {
            event.preventDefault()
            drawer.focus?.({ preventScroll: true })
          }
          return
        }
        if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'b') {
          event.preventDefault()
          if (railOpen) closeRail()
          else openRail()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          if (model.schedulerSettingsOpen) dispatch({ type: 'closeSchedulerSettings' })
          else if (drawerVisible) closeDrawer()
          else if (railOpen && selectedSession) setSelectedSession(null)
          else if (railOpen) closeRail()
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
      const drawerTitle = activeMorePanel === 'inbox' ? '待办中心'
        : activeMorePanel === 'evidence' ? '验收结果'
          : MORE_ENTRIES.find(entry => entry.id === activeMorePanel)?.label ?? '自动化'
      const advancedPanel = activeMorePanel === 'artifacts' ? h(ArtifactLibrary, {
        model, onLoad: filters => dispatch({ type: 'loadArtifacts', filters }),
        onArtifact: item => dispatch({ type: 'openWorkbenchArtifact', run: item, item }),
      })
        : activeMorePanel === 'inbox' ? h(Inbox, { model, dispatch })
          : activeMorePanel === 'notifications' ? h(NotificationsPanel, { model, dispatch })
            : activeMorePanel === 'capabilities' ? h(CapabilitiesPanel, { model, dispatch })
              : activeMorePanel === 'memory' ? h(MemoryPanel, { model, dispatch })
                : activeMorePanel === 'repo-wiki' ? h(RepoWikiPanel, { model, dispatch })
                  : activeMorePanel === 'runtime' ? h(RuntimePanel, { model, dispatch })
                    : activeMorePanel === 'evidence' ? h(EvidencePanel, { model, dispatch })
                      : activeMorePanel === 'cost' ? h(CostPanel, { model, dispatch })
                        : activeMorePanel === 'profiles' ? h(ProfilesPanel, { model, dispatch })
                          : activeMorePanel === 'device' ? h(DevicePanel, { model, dispatch })
                            : activeMorePanel === 'plan' ? h(PlanPreviewPanel, { model, dispatch })
                              : activeMorePanel === 'shares' ? h(SharesPanel, { model, dispatch })
                                : activeMorePanel === 'market' ? h(MarketPanel, { model, dispatch })
                                  : activeMorePanel === 'cloud-worker' ? h(CloudWorkerPanel, { model, dispatch })
                                    : activeMorePanel === 'automation' ? h(AutomationsPanel, { model, dispatch })
                                      : h(CollectionPanel, { model, dispatch, panel: activeMorePanel })
      const showHome = homeVisible && empty
      return h('div', { className: 'dsa-root', onKeyDown, tabIndex: -1, ref: rootRef },
        model.toast
          ? (Toast ? h(Toast, {
            key: model.toast.text, text: model.toast.text,
            tone: model.toast.kind === 'ok' ? 'success' : undefined, holdMs: model.toast.kind === 'err' ? 6000 : 3000,
            onDone: () => dispatch({ type: 'dismissToast' }),
          }) : h(Notice, { toast: model.toast })) : null,
        h(Header, {
          title: conversationTitle(model), railOpen, buttonRef: workbenchTriggerRef,
          onOpenSchedulerSettings: () => dispatch({ type: 'openSchedulerSettings' }),
          onToggleRail: () => railOpen ? closeRail() : openRail(),
        }),
        h('div', { className: 'dsa-body', 'data-rail': railOpen ? 'open' : 'closed' },
          h('main', { className: 'dsa-main', 'data-empty': empty, 'data-main-chat': 'true' },
            model.schedulerSettingsOpen
              ? h(SchedulerSettingsView, { model, dispatch })
              : h(ReactFragment, null, showHome
              ? h('div', { className: 'dsa-scroll', role: 'log', 'aria-live': 'polite', 'aria-label': '对话', 'data-conversation': 'home' },
                  h(SessionHome, {
                    onExample: chatUnavailable ? null : () => sendGoal(EXAMPLE_GOAL),
                  }))
              : h(Transcript, {
                  model, scrollRef: model.scrollRef,
                  onChoose: (requestId, target) => dispatch({ type: 'chooseTask', requestId, target }),
                  footer: h(PendingActions, {
                    model,
                    onAnswer: (runId, attentionId, answer, note, owner) => dispatch({ type: 'answer', runId, attentionId, answer, note, owner }),
                    onGoalAction: (goalId, action, body, owner) => dispatch({ type: 'goalAction', goalId, action, body, owner }),
                    onDecide: (id, decision) => dispatch({ type: 'decide', id, decision }),
                  }),
                }),
            h('div', { className: 'dsa-compose-area' },
              h(SendRecovery, {
                error: model.sendError,
                onRetry: () => dispatch({ type: 'send', retry: model.sendError }),
              }),
              chatUnavailable ? h('div', { className: 'dsa-chat-unavailable', role: 'status' },
                model.capabilities.reason || '暂时无法对话') : null,
              h(Composer, {
                model, minimal: false, disabled: chatUnavailable, apiRef: composerApi,
                insert: model.uploadInsert, uploading: model.uploading === true,
                onInserted: () => dispatch({ type: 'inserted' }),
                onUpload: (file, project) => dispatch({ type: 'upload', file, project }),
                onSend: sendGoal,
                onStopSending: () => dispatch({ type: 'stopSending' }),
                onClearReply: () => dispatch({ type: 'reply' }),
              })))),
          railOpen ? h(Rail, {
            model, selectedSession, onClose: closeRail, onBack: () => setSelectedSession(null),
            onSelect: previewSession, onOpenSession: openStandalone, onOpenChild,
            onOpen: openTaskTarget,
            onGoal: goalId => dispatch({ type: 'focusGoal', goalId: goalId === model.selectedGoalId ? null : goalId }),
            onReply: replyRun, onRecord: recordFact,
            onInbox: () => dispatch({ type: 'showInbox', open: true }),
            onGoalAction: (goalId, action, body, owner) => dispatch({ type: 'goalAction', goalId, action, body, owner }),
            onArtifact: (run, item) => {
              const sessionId = run?.parentSessionId ?? run?.ownerSessionId ?? run?.sessionId
              if (sessionId) previewSession({ sessionId, title: sessionTitle(model, sessionId), taskId: run?.id, artifact: item })
            },
            onBind: (goalId, payload) => dispatch({ type: 'sourceBind', ...payload }),
            onUnbind: item => dispatch({ type: 'sourceUnbind', id: item?.id ?? item }),
          }) : null),
        drawerVisible ? h(ReactFragment, null,
          h('button', { type: 'button', className: 'dsa-inspector-scrim', tabIndex: -1, 'aria-label': '关闭面板', onClick: closeDrawer }),
          h('aside', { className: 'dsa-inspector-drawer', role: 'dialog', 'aria-modal': true, 'aria-labelledby': 'dsa-inspector-drawer-title' },
            h('header', { className: 'dsa-inspector-drawer-head' },
              h('h2', { id: 'dsa-inspector-drawer-title' }, drawerTitle),
              h(IconButton, { icon: 'close', label: '关闭面板', onClick: closeDrawer })),
            h('div', { className: 'dsa-inspector-drawer-body' },
              h('div', { className: 'dsa-workbench-scroll' },
                model.more?.error ? h('div', { className: 'dsa-more-error', role: 'alert' },
                  model.more.error,
                  h('button', { type: 'button', className: 'dsa-linkbtn', onClick: () => dispatch({ type: 'loadMore', panel: activeMorePanel, force: true }) }, '重试')) : null,
                model.more?.loading ? h('div', { className: 'dsa-workbench-empty', role: 'status' }, '正在读取…') : null,
                !model.more?.loading ? (activeMorePanel === 'inbox'
                  ? h(Inbox, { model, dispatch })
                  : activeMorePanel === 'evidence' ? h(EvidencePanel, { model, dispatch }) : advancedPanel) : null)))) : null)
    }

    /** One-line status above the composer; errors stay until replaced. */
    function Notice(props) {
      if (!props.toast) return null
      return h('div', { className: 'dsa-toast', role: 'status', 'aria-live': 'polite', 'aria-atomic': true, 'data-kind': props.toast.kind }, props.toast.text)
    }

    function Panel({ ctx, onOpenChild } = {}) {
      const [model, setModel] = react.useState(initialModel)
      const [attempt, setAttempt] = react.useState(0)
      const scrollRef = react.useRef(null)
      const modelRef = react.useRef(model)
      const workbenchRequest = react.useRef(0)
      const taskRequest = react.useRef(0)
      const detailRequest = react.useRef(0)
      const workerRequest = react.useRef(0)
      const workerTarget = react.useRef(null)
      const previewRequest = react.useRef(0)
      const sendGeneration = react.useRef(0)
      const sendRequest = react.useRef(null)
      const sendAbort = react.useRef(null)
      const artifactRequest = react.useRef(0)
      const automationRequest = react.useRef(0)
      const moreRequest = react.useRef(0)
      const memoryRequest = react.useRef(0)
      const automationRunKeys = react.useRef(new Map())
      const sessionRequest = react.useRef({ sessionId: model.sessionId, generation: 0 })
      if (sessionRequest.current.sessionId !== model.sessionId) {
        sessionRequest.current = { sessionId: model.sessionId, generation: sessionRequest.current.generation + 1 }
        invalidateSelectionRequests()
        workbenchRequest.current += 1
        artifactRequest.current += 1
        automationRequest.current += 1
        moreRequest.current += 1
        memoryRequest.current += 1
        previewRequest.current += 1
        sendGeneration.current += 1
        sendRequest.current = null
        sendAbort.current = null
      }
      // Router mode can legitimately have a null session, so null cannot also
      // mean "selection has not been restored yet".
      const restoredSelection = react.useRef({ sessionId: undefined, restored: false })
      modelRef.current = model

      // Every task/goal/worker selection is one generation. Invalidate all
      // related lookups together so a late task search cannot resume into an
      // old run detail or overwrite a newer worker selection.
      function invalidateSelectionRequests() {
        taskRequest.current += 1
        detailRequest.current += 1
        workerRequest.current += 1
        workerTarget.current = null
      }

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
          // The console session list belongs to chat mode; router mode answers
          // that endpoint with 405. Ask for it only when it is authoritative.
          const routerMode = Number(modelRef.current.routerRevision) >= 0
          const [workbench, sources, sessions] = await Promise.all([
            call('/workbench?scope=global'),
            call('/sources').catch(() => null),
            routerMode ? null : call('/sessions').catch(() => null),
          ])
          const sessionRows = Array.isArray(sessions) ? sessions : sessions?.sessions
          const nextWorkbench = Array.isArray(sessionRows) ? { ...workbench, sessions: sessionRows } : workbench
          patch(current => {
            if (request !== workbenchRequest.current || current.sessionId !== workbench.sessionId) return current
            const run = workbench.runs?.find(item => item.id === current.detail?.id)
            const detail = run ? { ...run, report: run.reportTruncated && current.detail.report?.startsWith(run.report) ? current.detail.report : run.report } : current.detail
            return { ...current, workbench: nextWorkbench, workbenchError: '', detail, sourceState: sources ?? current.sourceState,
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
        const sessionId = modelRef.current.sessionId ?? null
        const generation = sessionRequest.current.generation
        const router = await call('/router')
        patch(current => current.sessionId === sessionId && generation === sessionRequest.current.generation
          ? applyRouter(current, router) : current)
      }

      const taskStates = listOf(model.runs).map(run => `${run.id}:${run.status}:${(run.attention ?? []).map(item => item.id).join(',')}`).join(';')
      const decisions = listOf(model.goals).flatMap(goal => (goal.decisions ?? []).map(item => item.id)).join(',')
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

      react.useEffect(() => {
        if (model.phase !== 'ready' || !model.workbench) return
        const sessionId = model.workbench.sessionId ?? model.sessionId ?? null
        const selectionSession = selectionSessionId(sessionId)
        if (restoredSelection.current.restored && restoredSelection.current.sessionId === selectionSession) return
        const sessionGeneration = sessionRequest.current.generation
        restoreSelection({ sessionId, workbench: model.workbench,
          openTask: action => actions.openTask(action), openRun: action => actions.openRun(action) })
          .then(restored => {
            if (restored && sessionGeneration === sessionRequest.current.generation
              && (modelRef.current.workbench?.sessionId ?? modelRef.current.sessionId ?? null) === sessionId) {
              restoredSelection.current = { sessionId: selectionSession, restored: true }
            }
          })
          .catch(() => { /* Keep the saved selection and retry after the next refresh. */ })
      }, [model.phase, model.sessionId, model.workbench?.sessionId, model.workbench])

      // Connect once per attempt: wait for the relay, then follow the feed.
      react.useEffect(() => {
        let alive = true
        let source = null
        const open = async () => {
          for (let index = 0; index < RETRIES; index += 1) {
            try {
              const data = await call('/state')
              if (!alive) return
              if ((data?.sessionId ?? null) !== (modelRef.current.sessionId ?? null)) invalidateSelectionRequests()
              patch(current => applyRouter({
                ...current,
                phase: 'ready',
                reason: '',
                hint: '',
                sessionId: data?.sessionId ?? null,
                routerRevision: data?.router?.revision ?? current.routerRevision,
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
              if (frame.type === 'session' && frame.sessionId !== modelRef.current.sessionId) {
                invalidateSelectionRequests()
                sendGeneration.current += 1
                sendRequest.current = null
                sendAbort.current = null
              }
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

      // Keep the newest row in view, but never yank a reader who has scrolled up.
      const attentionCount = listOf(model.workbench?.goals).length + listOf(model.inbox).length
      const initialScrollRef = react.useRef(false)
      react.useEffect(() => {
        const node = scrollRef.current
        if (!node) return
        const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 360
        if (!initialScrollRef.current || nearBottom || model.typing) {
          node.scrollTop = node.scrollHeight
          initialScrollRef.current = true
        }
      }, [model.messages.length, listOf(model.goals).length, attentionCount, model.typing])

      // The host toast fades itself after hold + fade; this timer only sweeps
      // up when the toast surface is unavailable.
      react.useEffect(() => {
        if (!model.toast) return undefined
        const timer = setTimeout(() => patch(current => ({ ...current, toast: null })), 8000)
        return () => clearTimeout(timer)
      }, [model.toast])

      const actions = {
        openSchedulerSettings: async () => {
          patch(current => ({ ...current, schedulerSettingsOpen: true, schedulerSettingsLoading: true,
            schedulerSettingsError: '', schedulerSettingsNotice: '' }))
          try {
            const data = await call('/profiles', { method: 'POST', body: JSON.stringify({ action: 'executors', includeDisabled: true }) })
            const rows = Array.isArray(data) ? data : data?.profiles ?? []
            const roles = ['worker', 'reviewer', 'researcher', 'executor']
            const roleIds = { worker: 'builtin-writer', reviewer: 'builtin-reviewer', researcher: 'builtin-research', executor: 'builtin-coder' }
            const profiles = roles.map(role => rows.find(item => item.id === roleIds[role]) ?? rows.find(item => item.role === role)).filter(Boolean)
            if (profiles.length !== roles.length) throw new Error('执行角色档案尚未初始化，请重试')
            patch(current => ({ ...current, schedulerProfiles: profiles, schedulerSettingsLoading: false }))
            return true
          } catch (error) {
            patch(current => ({ ...current, schedulerSettingsLoading: false, schedulerSettingsError: friendlyError(error).message }))
            return false
          }
        },
        closeSchedulerSettings: () => patch(current => ({ ...current, schedulerSettingsOpen: false,
          schedulerSettingsError: '', schedulerSettingsNotice: '' })),
        updateSchedulerProfile: ({ id, field, value }) => patch(current => ({ ...current,
          schedulerProfiles: current.schedulerProfiles.map(profile => profile.id === id ? { ...profile, [field]: value } : profile),
          schedulerSettingsNotice: '' })),
        toggleSchedulerValue: ({ id, field, value }) => patch(current => ({ ...current,
          schedulerProfiles: current.schedulerProfiles.map(profile => profile.id === id
            ? { ...profile, [field]: (Array.isArray(profile[field]) ? profile[field] : []).includes(value)
              ? profile[field].filter(item => item !== value) : [...(Array.isArray(profile[field]) ? profile[field] : []), value] }
            : profile), schedulerSettingsNotice: '' })),
        saveSchedulerSettings: async () => {
          const profiles = modelRef.current.schedulerProfiles ?? []
          patch(current => ({ ...current, schedulerSettingsSaving: true, schedulerSettingsError: '', schedulerSettingsNotice: '' }))
          try {
            const saved = []
            for (const profile of profiles) {
              const { id, revision, name, instructions, model: routeModel, provider, tools, permissions } = profile
              saved.push(await call('/profiles', { method: 'POST', body: JSON.stringify({ action: 'update', id,
                expectedRevision: revision, patch: { revision, name, instructions, model: routeModel || null, provider: provider || null, tools, permissions } }) }))
            }
            patch(current => ({ ...current, schedulerProfiles: saved, schedulerSettingsSaving: false,
              schedulerSettingsNotice: '已保存；新派工将使用这些角色配置。' }))
            return true
          } catch (error) {
            patch(current => ({ ...current, schedulerSettingsSaving: false, schedulerSettingsError: friendlyError(error).message }))
            return false
          }
        },
        refreshWorkbench: () => refreshWorkbench().catch(() => {}),
        openSession: async ({ sessionId }) => {
          const id = typeof sessionId === 'string' ? sessionId.trim() : ''
          if (!id) throw new Error('sessionId is required')
          // Conversation navigation belongs to the Host. Never emulate it via
          // the console switch endpoint: that would leave two authorities for
          // the active session and make the preview disagree with the shell.
          const openSession = typeof onOpenSession === 'function'
            ? onOpenSession
            : typeof ctx?.uiWorkspace?.openSession === 'function'
              ? sessionId => ctx.uiWorkspace.openSession(sessionId)
              : null
          if (!openSession) throw new Error('无法打开会话：当前宿主不支持会话跳转')
          let target
          try {
            target = await openSession(id)
          } catch (error) {
            throw new Error(`无法打开会话：${friendlyError(error).message}`)
          }
          if (target === false || target === null) throw new Error('无法打开会话：宿主没有找到这个会话')
          return target ?? { sessionId: id, opened: true }
        },
        reply: ({ message }) => {
          sendGeneration.current += 1
          sendRequest.current = null
          sendAbort.current = null
          return patch(current => ({ ...current, reply: message ? { id: message.id, text: message.text.slice(0, 800) } : null, sendError: null, sending: false }))
        },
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
          const goal = modelRef.current.workbench?.goals?.find(item => item.id === goalId)
          if (goalId) rememberSelection(modelRef.current.sessionId, goalId, {
            kind: 'goal', owner: goal?.ownerSessionId ?? goal?.parentSessionId ?? null,
          })
          else forgetSelection(modelRef.current.sessionId)
          patch(current => ({ ...current, inboxOpen: false, selectedGoalId: goalId }))
        },
        openTask: async ({ taskId }) => {
          invalidateSelectionRequests()
          const request = taskRequest.current
          const current = modelRef.current
          const sessionId = current.sessionId ?? null
          const sessionGeneration = sessionRequest.current.generation
          const isCurrent = () => request === taskRequest.current
            && sessionId === (modelRef.current.sessionId ?? null)
            && sessionGeneration === sessionRequest.current.generation
          const base = current.workbench
          const known = base?.goals?.some(goal => goal.id === taskId) || base?.runs?.some(run => run.id === taskId)
          let data
          try {
            data = known ? base : await call(`/workbench?q=${encodeURIComponent(taskId)}`)
          } catch (error) {
            if (!isCurrent()) return false
            throw error
          }
          if (!isCurrent()) return false
          const goal = data?.goals?.find(item => item.id === taskId)
          if (goal) {
            patch(model => ({ ...model, focusedBench: known ? null : data }))
            actions.focusGoal({ goalId: taskId })
            return
          }
          const run = data?.runs?.find(item => item.id === taskId)
          if (run) return actions.openRun({ runId: run.id, owner: run.parentSessionId })
          throw new Error('任务暂时无法打开')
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
          actions.focusGoal({ goalId: null })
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
          })
        },
        removeShare: async ({ id }) => mutateMore(`share:${id}:remove`, async () => {
          const result = await call('/shares', { method: 'POST', body: JSON.stringify({ action: 'remove', id }) })
          patch(current => ({ ...current, more: { ...current.more,
            lastShare: current.more.lastShare?.share?.id === id ? null : current.more.lastShare } }))
          return result
        }),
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
        selectProject: ({ project }) => {
          sendGeneration.current += 1
          sendRequest.current = null
          sendAbort.current = null
          return patch(current => ({ ...current, project, uploadInsert: '', sendError: null, sending: false }))
        },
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
          const knownRun = run?.id === runId ? run
            : modelRef.current.workbench?.runs?.find(item => item.id === runId)
          const knownOwner = knownRun?.ownerSessionId ?? knownRun?.parentSessionId
          if (knownRun && (!owner || !knownOwner || owner === knownOwner)) {
            patch(current => ({
              ...current, detail: knownRun, detailBusy: false, detailError: '', detailTarget: null,
              selectedGoalId: knownRun.goalId ?? knownRun.id,
            }))
            await actions.artifact({ item: { ...descriptor, runId, owner: owner ?? knownOwner } })
            return
          }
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
          if (receipt.targets?.some(target => target.status === 'failed')) throw new Error('指令未送达工作子任务，请查看任务详情')
          return receipt
        },
        send: async action => {
          const { reply, project } = modelRef.current
          const retry = action.retry
          const sessionId = modelRef.current.sessionId
          const sendGen = sendGeneration.current
          const replyId = reply?.id ?? null
          // A second activation in the same context is a re-entry, not a new
          // turn. Context changes invalidate the generation and may start a new
          // request while the old network call is still settling.
          if (sendAbort.current && modelRef.current.sessionId === sessionId
            && sendGeneration.current === sendGen) return false
          const target = reply?.taskId ?? null
          const text = reply && !target ? `${reply.text.split(/\r?\n/).map(line => `> ${line}`).join('\n')}\n\n${action.text}` : action.text
          const payload = retry?.payload ?? { text, target, phaseId: reply?.phaseId, project: target ? null : project?.cwd,
            intent: target ? 'followup' : null }
          const fingerprint = JSON.stringify(payload)
          if (retry) sendRequest.current = { fingerprint, id: retry.id }
          else if (sendRequest.current?.fingerprint !== fingerprint) sendRequest.current = { fingerprint, id: globalThis.crypto.randomUUID() }
          const id = sendRequest.current.id
          const controller = new AbortController()
          sendAbort.current = controller
          const isCurrent = () => sendAbort.current === controller
            && modelRef.current.sessionId === sessionId
            && sendGeneration.current === sendGen
            && (modelRef.current.reply?.id ?? null) === replyId
          patch(current => ({ ...current, sending: true, sendError: null }))
          try {
            await call('/message', { method: 'POST', body: JSON.stringify({ ...payload, id }), signal: controller.signal })
            if (!isCurrent()) return false
            sendRequest.current = null
            patch(current => ({ ...current, reply: current.reply === reply ? null : current.reply, sendError: null }))
            await refreshRouter().catch(() => {})
            return true
          } catch (error) {
            if (!isCurrent()) return false
            const friendly = friendlyError(error)
            patch(current => ({ ...current, sendError: {
              id, fingerprint, payload, text: payload.text, message: friendly.message, hint: friendly.hint,
              technical: error.message, at: Date.now(),
            } }))
            throw error
          } finally {
            if (sendAbort.current === controller) {
              sendAbort.current = null
              patch(current => current.sessionId === sessionId && sendGeneration.current === sendGen
                ? { ...current, sending: false } : current)
            }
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
          invalidateSelectionRequests()
          const request = detailRequest.current
          previewRequest.current += 1
          const sessionId = modelRef.current.sessionId ?? null
          const sessionGeneration = sessionRequest.current.generation
          const listed = modelRef.current.workbench?.runs?.find(run => run.id === action.runId)
          const owner = action.owner ?? listed?.parentSessionId ?? sessionId
          patch(current => ({
            ...current, detail: null, detailBusy: true, detailError: '', detailTarget: { runId: action.runId, owner },
            selectedGoalId: null, inboxOpen: false, workerSession: null, preview: null, previewText: '', previewError: '', previewBusy: false,
          }))
          try {
            const run = await call(`/runs/${encodeURIComponent(action.runId)}?owner=${encodeURIComponent(owner ?? '')}`)
            if (request !== detailRequest.current || sessionGeneration !== sessionRequest.current.generation
              || sessionId !== (modelRef.current.sessionId ?? null)) return false
            patch(current => {
              const goalId = run.goalId ?? (current.workbench?.goals ?? []).find(goal =>
                (goal.phases ?? []).some(phase => phase.runId === run.id))?.id ?? null
              return {
                ...current, detail: run, detailBusy: false, detailError: '', detailTarget: null,
                workbench: workbenchWithRun(current, run),
                selectedGoalId: goalId && (current.workbench?.goals ?? []).some(goal => goal.id === goalId) ? goalId : run.id,
              }
            })
            rememberSelection(sessionId, run.id, { kind: 'run', owner: run.parentSessionId ?? run.ownerSessionId ?? owner })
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
            ?? (modelRef.current.detail ? { runId: modelRef.current.detail.id, owner: modelRef.current.detail.parentSessionId } : null)
          return target ? (target.childId ? actions.openWorker(target) : actions.openRun(target)) : false
        },
        openWorker: async ({ runId, childId, owner: requestedOwner }) => {
          invalidateSelectionRequests()
          const request = workerRequest.current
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
            selectedGoalId: null, workerSession: null,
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
          if (request !== workerRequest.current || sessionId !== (modelRef.current.sessionId ?? null)
            || workerTarget.current?.runId !== runId || workerTarget.current?.childId !== childId) return false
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
          patch(current => {
            const goalId = parentRun.goalId ?? (current.workbench?.goals ?? []).find(goal =>
              (goal.phases ?? []).some(phase => phase.runId === parentRun.id))?.id ?? null
            return { ...current, detail: parentRun, detailBusy: false, detailError: '', detailTarget: null,
              workbench: workbenchWithRun(current, parentRun),
              selectedGoalId: goalId && (current.workbench?.goals ?? []).some(goal => goal.id === goalId) ? goalId : parentRun.id,
              workerSession: { id: childId, runId, title: data.title, transcript } }
          })
          return true
        },
        closeWorker: () => {
          invalidateSelectionRequests()
          patch(current => ({ ...current, workerSession: null }))
        },
        closeRun: () => {
          invalidateSelectionRequests()
          previewRequest.current += 1
          forgetSelection(modelRef.current.sessionId)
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
          if (!answer || modelRef.current.goalBusy) return
          const owner = action.owner ?? modelRef.current.detail?.parentSessionId
          patch(current => ({ ...current, goalBusy: true }))
          try {
            await call('/answer', {
              method: 'POST',
              body: JSON.stringify({ owner, runId: action.runId, attentionId: action.attentionId, answer, note: action.note }),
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
          } finally {
            patch(current => ({ ...current, goalBusy: false }))
          }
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
          const sessionId = modelRef.current.sessionId ?? null
          const sessionGeneration = sessionRequest.current.generation
          const selectionGeneration = taskRequest.current
          const isCurrent = () => sessionId === (modelRef.current.sessionId ?? null)
            && sessionGeneration === sessionRequest.current.generation
            && selectionGeneration === taskRequest.current
          const cwd = typeof item.project === 'string' ? item.project : item.project?.cwd ?? modelRef.current.project?.cwd
          let created = null
          if (modelRef.current.routerRevision < 0) {
            try {
              created = await call('/session', { method: 'POST', body: JSON.stringify({ cwd }) })
            } catch (error) {
              if (!isCurrent()) return null
              if (error.status !== 405) throw error
            }
          }
          if (!isCurrent()) return null
          const name = artifactDisplayName(item, modelRef.current.detail ?? item)
          const location = item.path ?? item.href ?? ''
          const prompt = `请基于产物「${name}」继续：${location}`
          if (created) {
            sendGeneration.current += 1
            sendRequest.current = null
            sendAbort.current = null
          }
          invalidateSelectionRequests()
          const continuedSelectionGeneration = taskRequest.current
          const committedSessionId = created?.sessionId ?? sessionId
          const committedSessionGeneration = sessionRequest.current.generation
          patch(current => ({ ...current,
            ...(created ? { sessionId: created.sessionId, currentId: null, typing: false,
              messages: [], approvals: [], runs: [], goals: [], detail: null, workerSession: null,
              selectedGoalId: null, sending: false, sendError: null,
              inboxOpen: false, artifacts: [], workbench: null, workbenchError: '', automation: null,
              capabilities: created.capabilities ?? current.capabilities } : { detail: null, preview: null }),
            uploadInsert: prompt }))
          await new Promise(resolve => setTimeout(resolve, 0))
          const currentSessionGeneration = sessionRequest.current.generation
          const ownSessionSwitch = Boolean(created) && currentSessionGeneration === committedSessionGeneration + 1
          if (committedSessionId !== (modelRef.current.sessionId ?? null)
            || (currentSessionGeneration !== committedSessionGeneration && !ownSessionSwitch)
            || continuedSelectionGeneration !== taskRequest.current) return null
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
        dismissSendError: () => patch(current => ({ ...current, sendError: null })),
      }

      const dispatch = action => {
        // The shell must survive a failed action: show it, never throw.
        const run = actions[action.type]
        if (!run) return
        const failed = error => {
          const friendly = friendlyError(error)
          // sendError already owns the inline recovery UI; a second toast would
          // duplicate it and survive a successful retry. Other action toasts
          // and the explicit stop status keep their existing behavior.
          patch(current => ({
            ...current,
            reason: friendly.message,
            hint: friendly.hint,
            technicalReason: error.message,
            toast: action.type === 'send' && error?.name !== 'AbortError'
              ? current.toast
              : { kind: 'err', text: `${friendly.message}${friendly.hint ? ` ${friendly.hint}` : ''}` },
            phase: current.phase === 'loading' ? 'error' : current.phase,
          }))
          return false
        }
        try {
          return Promise.resolve(run(action)).then(result => result !== false).catch(failed)
        } catch (error) {
          return Promise.resolve(failed(error))
        }
      }

      return h(Seat, { model: { ...model, scrollRef }, dispatch, onOpenChild })
    }

    /**
     * The sidebar row's glyph. The host draws the row itself, so only the mark
     * belongs to this module; it uses the shell's icon set for the same reason
     * the panel does.
     */
    /**
     * The sidebar row shows the product's own artwork. It is inlined so the
     * entry costs no extra request, and rendered as an image so the glyph can
     * never drift into a lookalike.
     */
    const ENTRY_ICON = 'data:image/png;base64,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'

    const HOME_MARK = 'data:image/png;base64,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goDNolwuG2OSJGEvwqeFA7QxpuuZoijSWvOX9fb1SSWbjUaj2SSiVStXLVuybNu2hxutZi7KZVkGROS8DILxQwcvvfSnm446cv0RR9RqNSmVVMpYq5X+9V7HH8OAfpvEnQBGdiR6tBK9htQk5LNqpbhvz/b3vu/vvnPFtx2BQ8rIGnIEQmiFQMbECxcsesELX3TOOU8rl8txHAshnHXlcnnNmjWc53IxUq/XDxw4MDY62m63EVFrzfe6e2S991mWcYm0ZMmSI444opuczr9q62yxVOrt7e1COLVabWRkZO/evWmalkql73//e1/7xle1DDrNcEDnbW+198STThwYGOjvH0jTbGZmeufOnf/yL/945113FXJFay0n8pwUR1G+Xq//6s6te/bsPWLDEQMDA0zk4GwdEeu12tjYmPe+r6+PjaMLkfNP6Ob4AFAsFguFAldqSqkkSZI06e3r6+npMcakaRrH8fCi4Q0bNu7etWtyeiyfL4J3CN6TV0HUqtUuveSShcPDJ558UqNZF0JIpZjM+X/DA/2aHml3EkMAOiQvBWnMsjhEP1Qu/vLySz/wzrft3H5/GEWZz4zwPGwnlTJZonRw1lnnvOjPX7x06dI0Tdvttp17/IODgzQ3mFev1w8dOjQ6OpokSaADKQT/E1cofEbTNA3DcOHChWvXrl29evXSpUuttfNbYI8Bs4g4C240GuPj4zt37pyamgKAcrm8e/fu97//fdaaznA+AhA47577nOcet+W42mytp6eHiL73/e+9/wPvOzRyKBfmkiTheVmmhiBhZjIttVbhrj07tm6947DD1i1ZsrjRaLD1AICWSkjZaDRqtVqlUsnlckmSdIuyIAi6ZiSEGBgYKBQKhUKByzStdWZMmqZRFPX29kopeeq+v79vy5YtI4dGD42OIIAAxgisCkJjzJU/vTTI50877XTnjHUGAfn8cPrV+fz3GtB8r0VdIZz/egib/wOllI48dwcteKO8d0lPoIqZuejfPvbV9743TZqBlIYSkl4IRBAg0GXp0mUrXvXKV55wwolA1Gg0yNPqNWuOO+64cqXSBWna7fb+/ftHR0e5ROKxikd9ibXW2jAM+/v7165du2nTpiVLlpRKpSAIsizja+tivvPZe9Za7mumaTo2NkZzY4FKqY9/4hM7H9kWqBARPflABalNTj7xlDe+8Y0s49Ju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'

    function EntryIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 16
      return h('img', {
        src: ENTRY_ICON,
        width: size,
        height: size,
        alt: '',
        'aria-hidden': true,
        style: { display: 'block', borderRadius: size >= 24 ? 6 : 4, objectFit: 'cover' },
      })
    }

    /** @param {object} ctx - client root context. */
    function apply(ctx) {
      try {
        if (!h) return
        ensureStyle()
        const onOpenSession = typeof ctx.uiWorkspace?.openSession === 'function'
          ? sessionId => ctx.uiWorkspace.openSession(sessionId)
          : null
        // The right Sidebar owns the native subagent chat: DSH renders the
        // conversation, its composer, and its width, so this plugin only hands
        // over the child's address. Resolve lazily because the sidebar service
        // may be provided after this entry mounts.
        const onOpenChild = (childId, parentId, mode) => {
          if (!childId) return
          const address = `dsh-resource://subagentchat/session/${encodeURIComponent(childId)}`
            + `?parent=${encodeURIComponent(parentId ?? '')}&mode=${encodeURIComponent(mode ?? 'one-shot')}`
          let sidebarRight
          try {
            sidebarRight = typeof ctx.get === 'function' ? ctx.get('sidebarRight') : ctx.sidebarRight
          } catch {
            sidebarRight = undefined
          }
          if (sidebarRight && typeof sidebarRight.openResource === 'function') {
            try {
              sidebarRight.openResource(address)
              return
            } catch (error) {
              console.error('[dsh-superagent] the native subagent chat could not be opened', error)
            }
          }
          if (onOpenSession) onOpenSession(childId)
        }
        ctx.slots.inject('main', () => ctx.slots.register(
          { name: 'main', key: PANEL_ID },
          () => h(Panel, { ctx, onOpenChild }),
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
      exports.inject = ['slots', 'uiWorkspace']
      exports.recallSelection = recallSelection
      exports.rememberSelection = rememberSelection
      exports.restoreSelection = restoreSelection
      exports.drawerFocusableElements = drawerFocusableElements
      exports.trapDrawerFocus = trapDrawerFocus
      exports.restoreDrawerFocus = restoreDrawerFocus
      // Exposed for the client-side click test; the panel itself uses the
      // `openReceipt` action above.
      exports.openReceiptTarget = openReceiptTarget
      exports.todaySummary = todaySummary
      exports.summarizeRunTitle = summarizeRunTitle
      exports.workbenchTasks = workbenchTasks
      exports.currentTaskSnapshot = currentTaskSnapshot
      exports.runActionItems = runActionItems
      exports.recentSessionEntries = recentSessionEntries
      exports.recentTaskEntries = recentTaskEntries
      exports.recentTaskTitle = recentTaskTitle
      exports.homePreviewText = homePreviewText
      exports.artifactFileName = artifactFileName
      exports.sessionPreview = sessionPreview
      exports.dedupeAttentionErrors = dedupeAttentionErrors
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
