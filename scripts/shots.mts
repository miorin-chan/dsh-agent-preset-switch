import assert from 'node:assert/strict'
import { baselinePreset, bySel, byText, demoPreset, seedDemoPreset, startDemoConversation, type Page, type Pilot } from '@miorin/dsh-plugin-shots'

const trigger = bySel('.dshps-trigger[aria-label="切换智能体预设"]')
const menu = bySel('.dshps-menu[role="menu"]')
const option = byText(demoPreset.name, '.dshps-menu [role="menuitem"]')
const modal = bySel('[role="dialog"]:has(.dshps-section)')
const heroPreset = bySel('button[title="选择新任务使用的 Agent 预设"]')
const heroBaseline = byText(baselinePreset.name, '[role="menuitem"]')

async function openPicker(page: Page) {
  await page.waitFor(`Boolean(${heroPreset})`)
  assert.equal(typeof await page.click(heroPreset), 'object', 'Could not open the new-task preset picker')
  await page.waitFor(`Boolean(${heroBaseline})`)
  assert.equal(typeof await page.click(heroBaseline), 'object', 'Could not set the initial demo preset')
  await page.waitFor(`(${heroPreset})?.innerText.trim() === ${JSON.stringify(baselinePreset.name)}`)
  await startDemoConversation(page)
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
  async seed({ home }) { await seedDemoPreset(home, true) },
  scenes: [
    {
      id: 'entry',
      async capture(page) {
        await openPicker(page)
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
      async capture(page) {
        if (!(await page.eval(`Boolean(${option})`))) await openPicker(page)
        assert.equal(typeof await page.click(option), 'object', 'Could not choose the demo preset')
        const witness = await page.waitFor(`(() => {
          const dialog = ${modal}
          if (!dialog?.innerText.includes(${JSON.stringify(`切换到「${demoPreset.name}」？`)})) return false
          const groups = [...dialog.querySelectorAll('.dshps-section')].map(section => ({
            label: section.querySelector('.dshps-section-title')?.innerText,
            rows: [...section.querySelectorAll('.dshps-tag')].map(el => el.innerText),
          }))
          const controls = [...dialog.querySelectorAll('button')].map(button => button.innerText.trim()).filter(Boolean)
          if (!groups.some(group => group.label === '移除' && group.rows.includes('tool-bash'))
            || !groups.some(group => group.label === '新增' && group.rows.includes('release-persona (persona)'))
            || !controls.includes('切换') || !controls.includes('取消')) return false
          return { groups, controls, title: dialog.querySelector('h2')?.innerText ?? dialog.innerText.split('\\n')[0],
            preservesEarlierTurns: dialog.innerText.includes('已有回合保留它们运行时的工具') }
        })()`)
        return { finder: modal, padding: 22, isolate: true, witness }
      },
    },
  ],
}

export default pilot
