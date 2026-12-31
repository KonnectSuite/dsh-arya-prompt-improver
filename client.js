/**
 * Prompt improver — browser half.
 *
 * A compact control in the composer toolbar row that sends the current draft to
 * the Host route, writes the rewritten prompt back into the draft, and keeps a
 * one-click undo for that rewrite. Everything the composer needs comes from the
 * slot's standard props; nothing here imports a Harness Client package.
 *
 * The face also claims the row's seat in `plugins.row.config`, which is what
 * gives the plugin's row on the Plugins page a Configure control. Registering
 * there is required: the Host validates and stores the values against the schema
 * in `config.js` and hands them to this page, but it draws no form of its own.
 */

window.__ModuleLoader__.load({
  id: '@aryacode/dsh-arya-prompt-improver',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace for the pill's own labels. */
    const NS = 'prompt-improver'
    /** Route registered by the Host half; document-relative so the shell's base URI applies. */
    const ROUTE = 'api/prompt-improver.rewrite'
    /** Where the Configure page asks the Host which models exist. */
    const MODELS_ROUTE = 'api/prompt-improver.models'
    /** Composer phases in which the draft is read-only. */
    const FROZEN_PHASES = ['adjudicating', 'submitting', 'sending']
    /** How long a transient chip stays up. */
    const FLASH_MS = 2000
    /** Keys of the transient chips and the tone each paints. */
    const FLASH_TONE = { improved: 'success', already: 'neutral', conflict: 'warn' }

    const MAC = typeof navigator === 'object' && navigator !== null && /Mac|iPhone|iPad/.test(navigator.userAgent)
    const SHORTCUT_LABEL = MAC ? '\u2318\u2325\u23CE' : 'Ctrl+Alt+Enter'

    const EN = {
      improve: 'Improve prompt',
      undo: 'Undo rewrite',
      busy: 'Improving \u2014 click to cancel',
      improved: 'Improved',
      already: 'Already clear',
      conflict: 'Draft changed',
      failed: 'Rewrite failed',
      references: 'Remove @references to improve this prompt',
      commandOnly: 'Add a request after the command first',
    }

    const ZH = {
      improve: '\u4f18\u5316\u63d0\u793a\u8bcd',
      undo: '\u64a4\u9500\u6539\u5199',
      busy: '\u6b63\u5728\u4f18\u5316\u2014\u2014\u70b9\u51fb\u53d6\u6d88',
      improved: '\u5df2\u4f18\u5316',
      already: '\u5df2\u7ecf\u591f\u6e05\u695a',
      conflict: '\u8349\u7a3f\u5df2\u6539\u52a8',
      failed: '\u6539\u5199\u5931\u8d25',
      references: '\u8bf7\u5148\u79fb\u9664 @\u5f15\u7528 \u518d\u4f18\u5316',
      commandOnly: '\u8bf7\u5148\u5728\u547d\u4ee4\u540e\u5199\u4e0b\u9700\u6c42',
    }

    /**
     * Compare two drafts ignoring surrounding whitespace.
     * @param {unknown} a - first text.
     * @param {unknown} b - second text.
     * @returns {boolean} true when they are the same draft.
     */
    function sameText(a, b) {
      return typeof a === 'string' && typeof b === 'string' && a.trim() === b.trim()
    }

    /** A leading slash command token; mirrors the Host split so the guard matches. */
    const COMMAND_RE = /^\/([A-Za-z][\w-]*)(\s+|$)/

    /**
     * Split a leading slash command off a draft.
     * @param {string} text - the draft.
     * @returns {{ command: string, rest: string }} the command and the text after it.
     */
    function splitCommand(text) {
      const source = typeof text === 'string' ? text : ''
      const match = COMMAND_RE.exec(source)
      if (match === null) return { command: '', rest: source }
      return { command: match[0].trimEnd(), rest: source.slice(match[0].length) }
    }

    /** Undo entries per session, so a toolbar remount does not lose them. */
    const undoBySession = new Map()
    /** Keyboard-shortcut targets, one per mounted pill. */
    const runners = new Set()

    /**
     * Ask the mounted pill to run, if it can.
     * @returns {boolean} true when a pill consumed the shortcut.
     */
    function runFromShortcut() {
      for (const run of runners) {
        if (run()) return true
      }
      return false
    }

    /** Keep the editor focused: the host composer's own buttons do the same. */
    function keepFocus(event) {
      event.preventDefault()
    }

    /**
     * A sparkle glyph for the main action.
     * @param {number} size - pixel size.
     * @returns {import('react').ReactElement} the icon.
     */
    function sparkleIcon(size) {
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true, focusable: 'false',
      },
        h('path', { d: 'M11.4 3.4l1.7 4.5 4.5 1.7-4.5 1.7-1.7 4.5-1.7-4.5L5.2 9.6l4.5-1.7z', fill: 'currentColor' }),
        h('path', { d: 'M18.3 14.4l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z', fill: 'currentColor', opacity: '0.78' }),
        h('path', { d: 'M5.4 15.2l.7 1.7 1.7.7-1.7.7-.7 1.7-.7-1.7-1.7-.7 1.7-.7z', fill: 'currentColor', opacity: '0.6' }))
    }

    /**
     * An undo arrow for the revert action.
     * @param {number} size - pixel size.
     * @returns {import('react').ReactElement} the icon.
     */
    function undoIcon(size) {
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': true, focusable: 'false',
      },
        h('path', {
          d: 'M9.4 6.6L5 11l4.4 4.4', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8',
          'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        }),
        h('path', {
          d: 'M5.6 11h7.7a4.6 4.6 0 010 9.2h-2.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8',
          'stroke-linecap': 'round',
        }))
    }

    /** A minimal busy indicator. */
    function spinnerIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 16, height: 16, 'aria-hidden': true, focusable: 'false', className: 'pi-spin',
      },
        h('circle', { cx: '12', cy: '12', r: '8', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', opacity: '0.22' }),
        h('path', { d: 'M12 4a8 8 0 018 8', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' }))
    }

    /** Styles, rendered inside the component so unmounting removes them. Tokens only. */
    const CSS = [
      '.pi-root{display:inline-flex;align-items:center;gap:2px;}',
      '.pi-flash{font-size:12px;line-height:28px;white-space:nowrap;padding:0 4px;color:var(--dsw-alias-label-secondary);}',
      '.pi-flash[data-tone="success"]{color:var(--dsw-alias-state-success-primary);}',
      '.pi-flash[data-tone="warn"]{color:var(--dsw-alias-state-warn-primary);}',
      '.pi-button{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;',
      'border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;}',
      '.pi-button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);}',
      '.pi-button[data-state="error"]{color:var(--dsw-alias-state-error-primary);}',
      '.pi-button[data-state="busy"]{color:var(--dsw-alias-brand-primary);}',
      '.pi-button:disabled{color:var(--dsw-alias-state-idle-primary);opacity:0.55;cursor:default;}',
      '.pi-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.pi-spin{animation:pi-spin 0.9s linear infinite;}',
      '@keyframes pi-spin{to{transform:rotate(360deg);}}',
      '@media (prefers-reduced-motion: reduce){.pi-spin{animation:none;}}',
    ].join('')

    /**
     * The composer control.
     * @param {object} props - slot standard props plus the locale translator.
     * @returns {import('react').ReactElement} the pill.
     */
    function Pill(props) {
      const { sessionId, useInput, inputActions, useProjection } = props
      const tr = typeof props.t === 'function'
        ? props.t
        : (key) => EN[key] ?? key

      const state = useInput((snapshot) => snapshot)
      const route = useProjection('modelSelection')

      const [status, setStatus] = React.useState('idle')
      const [error, setError] = React.useState('')
      const [flash, setFlash] = React.useState('')
      const [undo, setUndo] = React.useState(() => undoBySession.get(sessionId) ?? null)

      const abortRef = React.useRef(null)
      const busyRef = React.useRef(false)
      const latest = React.useRef(null)

      const draft = typeof state.draft === 'string' ? state.draft : ''
      const draftRev = state.draftRev
      const phase = state.phase
      const occurrences = Array.isArray(state.occurrences) ? state.occurrences : []

      const split = splitCommand(draft)
      const hasDraft = draft.trim() !== ''
      const restEmpty = split.rest.trim() === ''
      const frozen = FROZEN_PHASES.includes(phase)
      const hasReferences = occurrences.length > 0
      const canRun = !frozen && hasDraft && !restEmpty && !hasReferences
      const busy = status === 'busy'
      const canUndo = undo !== null && !frozen && sameText(draft, undo.after)

      busyRef.current = busy
      latest.current = { draft, draftRev, phase, occurrences, route, sessionId }

      React.useEffect(() => {
        if (flash === '') return undefined
        const timer = setTimeout(() => setFlash(''), FLASH_MS)
        return () => clearTimeout(timer)
      }, [flash])

      React.useEffect(() => {
        setUndo(undoBySession.get(sessionId) ?? null)
      }, [sessionId])

      React.useEffect(() => () => {
        if (abortRef.current !== null) abortRef.current.abort()
      }, [])

      /**
       * Send the draft, then write the result back unless the draft moved on.
       * @returns {Promise<void>} resolves when the attempt settles.
       */
      async function rewrite() {
        const current = latest.current
        if (current === null) return
        const requestDraft = current.draft
        const requestRev = current.draftRev
        const controller = new AbortController()
        abortRef.current?.abort()
        abortRef.current = controller
        setStatus('busy')
        setError('')
        setFlash('')
        try {
          const answer = await fetch(ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              text: requestDraft,
              sessionId: current.sessionId,
              provider: current.route?.provider,
              model: current.route?.model,
              reasoningEffort: current.route?.reasoningEffort,
            }),
            signal: controller.signal,
            credentials: 'same-origin',
          })
          const payload = await answer.json().catch(() => null)
          if (payload === null || typeof payload !== 'object') {
            throw new Error(`The rewrite failed (HTTP ${answer.status}).`)
          }
          if (payload.ok !== true) {
            throw new Error(typeof payload.message === 'string' && payload.message !== ''
              ? payload.message
              : 'The rewrite failed.')
          }
          const text = typeof payload.text === 'string' ? payload.text : ''
          if (text === '') throw new Error('The model returned nothing usable.')
          if (latest.current === null || latest.current.draftRev !== requestRev) {
            setStatus('idle')
            setFlash('conflict')
            return
          }
          if (payload.unchanged === true || sameText(text, requestDraft)) {
            setStatus('idle')
            setFlash('already')
            return
          }
          inputActions.setDraft(text)
          undoBySession.set(sessionId, { before: requestDraft, after: text })
          setUndo({ before: requestDraft, after: text })
          setStatus('idle')
          setFlash('improved')
        } catch (failure) {
          if (failure !== null && typeof failure === 'object' && failure.name === 'AbortError') {
            setStatus('idle')
            return
          }
          setStatus('error')
          setError(failure instanceof Error && failure.message !== '' ? failure.message : 'The rewrite failed.')
        } finally {
          if (abortRef.current === controller) abortRef.current = null
        }
      }

      /**
       * Click handler: start, or cancel when already working.
       * @param {boolean} fromShortcut - true when the keyboard asked for it.
       * @returns {boolean} true when the shortcut was consumed.
       */
      function trigger(fromShortcut) {
        if (busyRef.current) {
          if (!fromShortcut && abortRef.current !== null) abortRef.current.abort()
          return !fromShortcut
        }
        if (!canRun) return false
        void rewrite()
        return true
      }

      /** Restore the draft the rewrite replaced. */
      function undoRewrite() {
        const entry = undoBySession.get(sessionId)
        if (entry === undefined || entry === null) return
        undoBySession.delete(sessionId)
        setUndo(null)
        setFlash('')
        inputActions.setDraft(entry.before)
      }

      React.useEffect(() => {
        const run = () => {
          if (busyRef.current) return false
          const current = latest.current
          if (current === null) return false
          const parts = splitCommand(current.draft)
          const allowed = !FROZEN_PHASES.includes(current.phase)
            && current.draft.trim() !== ''
            && parts.rest.trim() !== ''
            && current.occurrences.length === 0
          if (!allowed) return false
          void rewrite()
          return true
        }
        runners.add(run)
        return () => {
          runners.delete(run)
        }
      })

      const title = busy
        ? tr('busy')
        : status === 'error'
          ? `${tr('failed')} \u2014 ${error}`
          : hasReferences
            ? tr('references')
            : hasDraft && restEmpty
              ? tr('commandOnly')
              : `${tr('improve')} (${SHORTCUT_LABEL})`

      return h('span', { className: 'pi-root', 'data-prompt-improver': '' },
        h('style', { key: 'style' }, CSS),
        flash === ''
          ? null
          : h('span', {
            key: 'flash',
            className: 'pi-flash',
            'data-tone': FLASH_TONE[flash] ?? 'neutral',
            'aria-live': 'polite',
          }, tr(flash)),
        canUndo
          ? h('button', {
            key: 'undo',
            type: 'button',
            className: 'pi-button',
            'aria-label': tr('undo'),
            title: tr('undo'),
            onMouseDown: keepFocus,
            onClick: undoRewrite,
          }, undoIcon(16))
          : null,
        h('button', {
          key: 'improve',
          type: 'button',
          className: 'pi-button',
          'data-state': busy ? 'busy' : status === 'error' ? 'error' : 'idle',
          'aria-label': tr('improve'),
          'aria-busy': busy ? 'true' : undefined,
          title,
          disabled: !busy && !canRun,
          onMouseDown: keepFocus,
          onClick: () => {
            trigger(false)
          },
        }, busy ? spinnerIcon() : sparkleIcon(18)))
    }

    /** Row id as the bundle patch declares it. The Host's own form lookup keys on this alone. */
    const ROW_ID = 'prompt-improver'
    /** Seat key for the row's Configure control: `<package name>#<row id>`. */
    const ROW_KEY = '@aryacode/dsh-arya-prompt-improver#prompt-improver'

    /**
     * The two config keys the model picker writes as one choice. A provider route
     * and a model id are stored separately so nothing ever has to parse a config
     * value back into a pair, and a model id containing a slash stays intact.
     */
    const MODEL_KEYS = Object.freeze({ provider: 'staticProvider', model: 'staticModel' })

    /** The two modes, in the order the select lists them. */
    const MODEL_MODE_OPTIONS = Object.freeze([
      Object.freeze({ value: 'auto', label: 'Auto \u2014 the model selected in the chat' }),
      Object.freeze({ value: 'static', label: 'Static \u2014 always this model' }),
    ])

    /**
     * One entry per setting, in the order the page draws them. The bounds and
     * wording here are for the controls; `config.js` owns the values the Host
     * validates and clamps with, and `test/config.test.mjs` fails if the two
     * disagree, so a knob cannot quietly drift out of its declared range.
     */
    const KNOBS = [
      {
        key: 'modelMode',
        label: 'Model',
        type: 'select',
        options: MODEL_MODE_OPTIONS,
        hint: 'Auto follows whatever model the composer has selected, so the rewrite always matches the conversation. Static pins one model for every rewrite, whatever the chat is set to.',
      },
      {
        key: 'staticModel',
        label: 'Static model',
        type: 'model',
        hint: 'The model used when Model is set to Static. The list comes from the providers installed in this profile.',
      },
      {
        key: 'maxInputChars',
        label: 'Maximum draft length',
        type: 'number',
        min: 1,
        max: 200000,
        step: 1,
        hint: 'Longest draft the button will accept, in characters. Raising it lets you improve a pasted document but costs input tokens; lowering it turns the button off for anything longer than a short request.',
      },
      {
        key: 'maxTokens',
        label: 'Maximum output tokens',
        type: 'number',
        min: 64,
        max: 16000,
        step: 1,
        hint: 'Cap on the rewrite the model may produce, in output tokens. A detailed rewrite of a long draft needs headroom; a low cap can cut the improvement off mid-sentence.',
      },
      {
        key: 'temperature',
        label: 'Temperature',
        type: 'number',
        min: 0,
        max: 2,
        step: 0.05,
        hint: 'How far the rewrite may depart from your wording. Near 0 keeps your vocabulary and structure and is the safest setting; higher values rephrase more freely and are less predictable.',
      },
      {
        key: 'timeoutMs',
        label: 'Request timeout',
        type: 'number',
        min: 1000,
        max: 600000,
        step: 1000,
        hint: 'How long to wait for the model before giving up, in milliseconds. Raise it for slow or reasoning-heavy models; lower it to fail fast when a provider is unresponsive.',
      },
      {
        key: 'extraInstructions',
        label: 'Extra instructions',
        type: 'text',
        max: 4000,
        hint: 'Style rules added to the system prompt, such as house terminology, a preferred answer shape, or wording to avoid. Left empty, only the built-in rules apply. Kept to 4,000 characters.',
      },
    ]

    /** Styles for the Configure page, rendered inside it so unmounting removes them. Tokens only. */
    const CONFIG_CSS = [
      '.pi-cfg{display:grid;gap:14px;max-width:640px;}',
      '.pi-cfg-field{display:grid;gap:4px;}',
      '.pi-cfg-label{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);}',
      '.pi-cfg-input{font:inherit;font-size:12px;padding:5px 8px;border-radius:6px;max-width:240px;',
      'border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);}',
      '.pi-cfg-textarea{font:inherit;font-size:12px;padding:5px 8px;border-radius:6px;min-height:76px;width:100%;',
      'box-sizing:border-box;resize:vertical;',
      'border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);}',
      '.pi-cfg-select{font:inherit;font-size:12px;padding:5px 8px;border-radius:6px;max-width:340px;width:100%;',
      'box-sizing:border-box;',
      'border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);}',
      '.pi-cfg-input:focus-visible,.pi-cfg-textarea:focus-visible,.pi-cfg-select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.pi-cfg-input:disabled,.pi-cfg-textarea:disabled,.pi-cfg-select:disabled{opacity:0.6;cursor:default;}',
      '.pi-cfg-hint{font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary);}',
      '.pi-cfg-note{font-size:12px;line-height:1.45;margin:0;color:var(--dsw-alias-label-secondary);}',
      '.pi-cfg-note[data-tone="success"]{color:var(--dsw-alias-state-success-primary);}',
      '.pi-cfg-note[data-tone="error"]{color:var(--dsw-alias-state-error-primary);}',
      '.pi-cfg-save{justify-self:start;font:inherit;font-size:12px;font-weight:600;padding:6px 14px;border-radius:6px;border:0;',
      'cursor:pointer;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);}',
      '.pi-cfg-save:disabled{background:var(--dsw-alias-state-idle-primary);opacity:0.6;cursor:default;}',
    ].join('')

    /**
     * Treat an absent knob and an empty field as the same "nothing entered", so a
     * row that has never been saved is not marked dirty.
     * @param {unknown} value - the knob's value.
     * @returns {string | number} something comparable and renderable in a field.
     */
    function field(value) {
      return value === undefined || value === null ? '' : value
    }

    /**
     * The one line the plugin list shows for this row's configuration.
     * @param {unknown} state - the Host's form state.
     * @returns {string} the summary.
     */
    function summaryText(state) {
      const value = state === undefined || state === null ? undefined : state.value
      if (value === undefined || value === null) return 'Settings'
      const pinned = field(value.modelMode) === 'static'
        ? `${field(value[MODEL_KEYS.provider])}/${field(value[MODEL_KEYS.model])}`
        : 'Auto'
      return `model ${pinned} \u00b7 temperature ${field(value.temperature)} \u00b7 max ${field(value.maxTokens)} tokens \u00b7 timeout ${field(value.timeoutMs)} ms`
    }

    /**
     * The row's Configure page, and the summary drawn beside its row.
     * @param props - `view` ('summary' or 'page'), the Host-owned `form`, and our lazy `configForms`.
     * @returns {import('react').ReactElement} the summary line or the form.
     */
    function ConfigPage(props) {
      const { view, form } = props

      // Resolved lazily: the Plugins page's own client half may load after this face.
      const configForms = typeof props.configForms === 'function' ? props.configForms() : props.configForms
      const live = configForms === undefined ? undefined : configForms.get(ROW_ID)
      const subscribe = React.useCallback(
        (listener) => (live === undefined ? () => {} : live.subscribe(listener)),
        [live],
      )
      const snapshot = React.useCallback(
        () => (live === undefined ? form?.state : live.getSnapshot()),
        [live, form],
      )
      const state = React.useSyncExternalStore(subscribe, snapshot)
      const [draft, setDraft] = React.useState(null)
      const [saving, setSaving] = React.useState(false)
      const [notice, setNotice] = React.useState('')
      // The model list comes from the Host: `llm.listModels` is not a remote
      // service, so only the Host half can read it. Fetched once per page mount,
      // with a retry, because an empty list would otherwise look like an empty profile.
      const [catalog, setCatalog] = React.useState({ status: 'loading', models: [], message: '' })
      const loadModels = React.useCallback(async () => {
        setCatalog({ status: 'loading', models: [], message: '' })
        try {
          const answer = await fetch(MODELS_ROUTE)
          const body = await answer.json().catch(() => null)
          if (!answer.ok || body === null || body.ok !== true || !Array.isArray(body.models)) {
            setCatalog({
              status: 'failed',
              models: [],
              message: body !== null && typeof body.message === 'string' ? body.message : 'The Host did not return a model list.',
            })
            return
          }
          setCatalog({ status: 'ready', models: body.models, message: '' })
        } catch (error) {
          setCatalog({
            status: 'failed',
            models: [],
            message: error instanceof Error && error.message !== '' ? error.message : String(error),
          })
        }
      }, [])
      React.useEffect(() => {
        if (view === 'page') void loadModels()
      }, [view, loadModels])

      if (view === 'summary') return h('span', null, summaryText(state))

      if (state === undefined) {
        return h('p', { className: 'pi-cfg-note' }, 'This row does not expose its configuration to the Plugins page.')
      }
      const value = state.value
      if (value === undefined) {
        return h('p', { className: 'pi-cfg-note' }, state.status === 'unavailable'
          ? 'This row has no configuration to change.'
          : 'Loading configuration\u2026')
      }

      const current = draft === null ? value : draft
      const writable = state.writable === true
      // The provider half is compared too: choosing the same model id under a
      // different provider changes the pair without changing `staticModel`.
      const dirty = KNOBS.some((knob) => field(current[knob.key]) !== field(value[knob.key]))
        || field(current[MODEL_KEYS.provider]) !== field(value[MODEL_KEYS.provider])

      /**
       * The visible value of the model picker for one pair of stored keys.
       * @param {object} pair - a config-shaped object holding the two model keys.
       * @returns {string} `provider/model`, or empty when either half is missing.
       */
      const modelValue = (pair) => {
        const provider = field(pair[MODEL_KEYS.provider])
        const model = field(pair[MODEL_KEYS.model])
        return provider === '' || model === '' ? '' : `${provider}/${model}`
      }

      /** Look up the pair behind an option value, so no id is ever re-parsed. */
      const byKey = new Map()
      /** Providers in catalog order, each with its models. */
      const groups = []
      const groupIndex = new Map()
      for (const model of catalog.models) {
        if (model === null || typeof model !== 'object' || typeof model.id !== 'string' || typeof model.provider !== 'string') continue
        const key = `${model.provider}/${model.id}`
        byKey.set(key, model)
        let group = groupIndex.get(model.provider)
        if (group === undefined) {
          group = { id: model.provider, name: typeof model.providerName === 'string' && model.providerName !== '' ? model.providerName : model.provider, models: [] }
          groupIndex.set(model.provider, group)
          groups.push(group)
        }
        group.models.push({ value: key, label: typeof model.name === 'string' && model.name !== '' && model.name !== model.id ? `${model.name} (${model.id})` : model.id })
      }

      /**
       * Validate every field, then write them as one change against the revision
       * the page read, so a concurrent edit elsewhere is refused rather than lost.
       * @returns {Promise<void>} resolves when the attempt settles.
       */
      async function save() {
        if (saving || !dirty) return
        if (field(current.modelMode) === 'static' && modelValue(current) === '') {
          setNotice('Choose a model for Static first, or set Model back to Auto.')
          return
        }
        const ops = []
        for (const knob of KNOBS) {
          if (knob.type === 'model') {
            // One visible choice, two stored keys: the provider route belongs to the pair.
            ops.push(
              { op: 'set', path: [MODEL_KEYS.provider], value: typeof current[MODEL_KEYS.provider] === 'string' ? current[MODEL_KEYS.provider] : '' },
              { op: 'set', path: [MODEL_KEYS.model], value: typeof current[MODEL_KEYS.model] === 'string' ? current[MODEL_KEYS.model] : '' },
            )
            continue
          }
          const entered = field(current[knob.key])
          if (knob.type === 'number') {
            const parsed = Number(entered)
            if (entered === '' || !Number.isFinite(parsed)) {
              setNotice(`Enter a number for ${knob.label}.`)
              return
            }
            ops.push({ op: 'set', path: [knob.key], value: parsed })
          } else {
            ops.push({ op: 'set', path: [knob.key], value: typeof entered === 'string' ? entered : '' })
          }
        }
        setSaving(true)
        setNotice('')
        try {
          const owner = live === undefined ? form : live
          const accepted = await owner.mutate(ops, state.revision)
          if (accepted) {
            setDraft(null)
            setNotice('Saved. The next rewrite uses the new values \u2014 no restart.')
          } else {
            setNotice('The Host refused the change.')
          }
        } catch (failure) {
          setNotice(failure instanceof Error && failure.message !== '' ? failure.message : String(failure))
        } finally {
          setSaving(false)
        }
      }

      return h('div', { className: 'pi-cfg' },
        h('style', { key: 'style' }, CONFIG_CSS),
        h('p', { className: 'pi-cfg-note' },
          'Every value is validated on save and clamped on read, and applies to the next rewrite without restarting the plugin.'),
        ...KNOBS.map((knob) => {
          const id = `pi-cfg-${knob.key}`
          const locked = !writable || saving
          // The model picker only means something while the mode is Static.
          const dormant = knob.type === 'model' && field(current.modelMode) !== 'static'
          let control
          if (knob.type === 'number') {
            control = h('input', {
              id,
              className: 'pi-cfg-input',
              type: 'number',
              min: knob.min,
              max: knob.max,
              step: knob.step,
              value: field(current[knob.key]),
              disabled: locked,
              onChange: (event) => {
                const raw = event.target.value
                setDraft({ ...current, [knob.key]: raw === '' ? '' : Number(raw) })
                setNotice('')
              },
            })
          } else if (knob.type === 'select') {
            control = h('select', {
              id,
              className: 'pi-cfg-select',
              value: field(current[knob.key]),
              disabled: locked,
              onChange: (event) => {
                setDraft({ ...current, [knob.key]: event.target.value })
                setNotice('')
              },
            }, ...knob.options.map((option) => h('option', { key: option.value, value: option.value }, option.label)))
          } else if (knob.type === 'model') {
            const pinned = modelValue(current)
            const options = [h('option', {
              key: 'none',
              value: '',
            }, dormant
              ? 'Not used while Model is Auto'
              : catalog.status === 'loading'
                ? 'Loading models\u2026'
                : pinned === ''
                  ? 'Choose a model'
                  : 'Do not pin a model')]
            // A pair this profile no longer offers stays visible rather than being
            // silently reset, so what the user saved is what they see.
            if (pinned !== '' && !byKey.has(pinned)) {
              options.push(h('option', { key: 'orphan', value: pinned }, `${pinned} \u2014 no longer offered here`))
            }
            for (const group of groups) {
              options.push(h('optgroup', { key: group.id, label: group.name },
                ...group.models.map((entry) => h('option', { key: entry.value, value: entry.value }, entry.label))))
            }
            control = h('select', {
              id,
              className: 'pi-cfg-select',
              value: pinned,
              disabled: locked || dormant || catalog.status === 'loading',
              onChange: (event) => {
                const picked = byKey.get(event.target.value)
                setDraft({
                  ...current,
                  [MODEL_KEYS.provider]: picked === undefined ? '' : picked.provider,
                  [MODEL_KEYS.model]: picked === undefined ? '' : picked.id,
                })
                setNotice('')
              },
            }, ...options)
          } else {
            control = h('textarea', {
              id,
              className: 'pi-cfg-textarea',
              rows: 4,
              value: field(current[knob.key]),
              disabled: locked,
              onChange: (event) => {
                setDraft({ ...current, [knob.key]: event.target.value })
                setNotice('')
              },
            })
          }

          const extras = []
          if (knob.type === 'model' && catalog.status === 'failed') {
            extras.push(h('span', { key: 'catalog-error', className: 'pi-cfg-note', 'data-tone': 'error' }, catalog.message))
            extras.push(h('button', {
              key: 'catalog-retry',
              type: 'button',
              className: 'pi-cfg-save',
              onClick: () => {
                void loadModels()
              },
            }, 'Try again'))
          }

          return h('div', { key: knob.key, className: 'pi-cfg-field' },
            h('label', { className: 'pi-cfg-label', htmlFor: id }, knob.label),
            control,
            h('span', { className: 'pi-cfg-hint' }, knob.hint),
            ...extras)
        }),
        notice === ''
          ? null
          : h('p', {
            key: 'notice',
            className: 'pi-cfg-note',
            'data-tone': notice.startsWith('Saved') ? 'success' : 'error',
            'aria-live': 'polite',
          }, notice),
        h('button', {
          key: 'save',
          type: 'button',
          className: 'pi-cfg-save',
          disabled: !writable || saving || !dirty,
          onClick: () => {
            void save()
          },
        }, saving ? 'Saving\u2026' : 'Save settings'))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: EN, zh: ZH }))

        ctx.effect(() => {
          const onKeyDown = (event) => {
            if (event.defaultPrevented || event.key !== 'Enter') return
            if (!(event.ctrlKey || event.metaKey) || !event.altKey || event.shiftKey) return
            const target = event.target
            if (target === null || typeof target !== 'object' || typeof target.closest !== 'function') return
            if (target.closest('[contenteditable="true"]') === null && target.closest('.pi-root') === null) return
            if (!runFromShortcut()) return
            event.preventDefault()
            event.stopPropagation()
          }
          window.addEventListener('keydown', onKeyDown, true)
          return () => window.removeEventListener('keydown', onKeyDown, true)
        })

        // The row's Configure control. This registration is what gives the row a
        // page at all: the seat key is `<package>#<row>` while the Host's own form
        // lookup keys on the row id alone. A Shell without the form service still
        // loads the face — the page then says so plainly instead of erroring.
        const configForms = () => {
          try {
            return ctx.get('configForms')
          } catch {
            return undefined
          }
        }

        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config',
          key: ROW_KEY,
          inject: () => ({ configForms }),
        }, ConfigPage))

        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right',
          id: 'prompt-improver',
          order: 10,
          locale: NS,
        }, Pill))
      },
    }
  },
})
