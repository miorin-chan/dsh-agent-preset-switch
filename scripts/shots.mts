import assert from 'node:assert/strict'
import { baselinePresetFor, bySel, byText, demoPresetFor, seedDemoPreset, startDemoConversation, type Page, type Pilot, type SceneContext } from '@miorin/dsh-plugin-shots'

const trigger = bySel('.dshps-trigger')
const menu = bySel('.dshps-menu[role="menu"]')
const optionFor = (name: string) => byText(name, '.dshps-menu [role="menuitem"]')
const modal = bySel('[role="dialog"]:has(.dshps-section)')

async function openPicker(page: Page, { locale, pick }: SceneContext) {
  const baselinePreset = baselinePresetFor(locale)
  const option = optionFor(demoPresetFor(locale).name)
  const heroPreset = bySel(`button[title="${pick('选择新任务使用的 Agent 预设', 'Choose the agent preset for your new task')}"]`)
  const heroBaseline = byText(baselinePreset.name, '[role="menuitem"]')
  await page.waitFor(`Boolean(${heroPreset})`)
  assert.equal(typeof await page.click(heroPreset), 'object', 'Could not open the new-task preset picker')
  await page.waitFor(`Boolean(${heroBaseline})`)
  assert.equal(typeof await page.click(heroBaseline), 'object', 'Could not set the initial demo preset')
  await page.waitFor(`(${heroPreset})?.innerText.trim() === ${JSON.stringify(baselinePreset.name)}`)
  await startDemoConversation(page, locale)
  await page.waitFor(`Boolean(${trigger})`)
  const badge = bySel('[data-session-preset-label]')
  const slot = `(${trigger})?.closest('[data-header-badge-action-slot]')`
  await page.waitFor(`Boolean(${badge}) && (${slot})?.getBoundingClientRect().width === 0`)
  await page.hover(badge)
  await page.waitFor(`(${slot})?.getBoundingClientRect().width === 24 && getComputedStyle(${trigger}).opacity === '1'`)
  assert.equal(typeof await page.click(trigger), 'object', 'Could not open the preset switcher')
  await page.waitFor(`Boolean(${option})`)
}

const pilot: Pilot = {
  locales: ['zh', 'en'],
  async seed({ home }, { locale }) { await seedDemoPreset(home, true, locale) },
  scenes: [
    {
      id: 'entry',
      async capture(page, context) {
        const demoPreset = demoPresetFor(context.locale)
        const option = optionFor(demoPreset.name)
        await openPicker(page, context)
        const witness = await page.waitFor(`(() => {
          const popup = ${menu}
          const trigger = ${trigger}
          const choice = ${option}
          if (!popup || trigger?.getAttribute('aria-expanded') !== 'true' || !choice) return false
          const choices = [...popup.querySelectorAll('.dshps-item')].map(item => ({
            name: item.querySelector('.dshps-item-name')?.innerText,
            description: item.querySelector('.dshps-item-desc')?.innerText,
          }))
          if (!choices.some(item => item.name === ${JSON.stringify(demoPreset.name)} && item.description === ${JSON.stringify(demoPreset.description)})) return false
          return { title: popup.querySelector('.dshps-menu-head')?.innerText, choices }
        })()`)
        return { finder: menu, padding: 12, isolate: true, witness }
      },
    },
    {
      id: 'main',
      async capture(page, context) {
        const { pick } = context
        const demoPreset = demoPresetFor(context.locale)
        const option = optionFor(demoPreset.name)
        const [title, removed, added, confirm, cancel, note] = [
          pick(`切换到「${demoPreset.name}」？`, `Switch to ${demoPreset.name}?`),
          pick('移除', 'Removed'), pick('新增', 'Added'), pick('切换', 'Switch'), pick('取消', 'Cancel'),
          pick('已有回合保留它们运行时的工具', 'Earlier turns keep the tools they ran with'),
        ]
        if (!(await page.eval(`Boolean(${option})`))) await openPicker(page, context)
        assert.equal(typeof await page.click(option), 'object', 'Could not choose the demo preset')
        const witness = await page.waitFor(`(() => {
          const dialog = ${modal}
          if (!dialog?.innerText.includes(${JSON.stringify(title)})) return false
          const groups = [...dialog.querySelectorAll('.dshps-section')].map(section => ({
            label: section.querySelector('.dshps-section-title')?.innerText,
            rows: [...section.querySelectorAll('.dshps-tag')].map(el => el.innerText),
          }))
          const controls = [...dialog.querySelectorAll('button')].map(button => button.innerText.trim()).filter(Boolean)
          if (!groups.some(group => group.label === ${JSON.stringify(removed)} && group.rows.includes('tool-bash'))
            || !groups.some(group => group.label === ${JSON.stringify(added)} && group.rows.includes('release-persona (persona)'))
            || !controls.includes(${JSON.stringify(confirm)}) || !controls.includes(${JSON.stringify(cancel)})) return false
          return { groups, controls, title: dialog.querySelector('h2')?.innerText ?? dialog.innerText.split('\\n')[0],
            preservesEarlierTurns: dialog.innerText.includes(${JSON.stringify(note)}) }
        })()`)
        return { finder: modal, padding: 22, isolate: true, witness }
      },
    },
  ],
}

export default pilot
