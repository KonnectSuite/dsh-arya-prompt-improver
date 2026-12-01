/**
 * Prompt improver — browser half.
 *
 * A compact control in the composer toolbar row that sends the current draft to
 * the Host route, writes the rewritten prompt back into the draft, and keeps a
 * one-click undo for that rewrite. Everything the composer needs comes from the
 * slot's standard props; nothing here imports a Harness Client package.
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