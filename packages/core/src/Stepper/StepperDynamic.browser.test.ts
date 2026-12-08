import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { defineComponent, h, ref } from 'vue'
import { StepperItem, StepperRoot, StepperTitle, StepperTrigger } from '.'

/**
 * Real-browser coverage for the dynamic add/remove scenarios from the task:
 * the active address step disappearing (pickup) and a gift step appended at
 * the end must keep highlight, live region, body and the Next control in sync.
 */
function mountCheckout(initialSteps: number[], initialCurrent: number) {
  const current = ref(initialCurrent)
  const steps = ref<number[]>(initialSteps)
  const App = defineComponent({
    setup() {
      return () => h(StepperRoot, {
        'modelValue': current.value,
        'onUpdate:modelValue': (value: number) => {
          current.value = value
        },
        'linear': true,
      }, {
        default: (slot: {
          nextStep: () => boolean
          prevStep: () => boolean
          isNextDisabled: boolean
          isPrevDisabled: boolean
        }) => [
          ...steps.value.map(step => h(StepperItem, { 'key': step, step, 'data-testid': `item-${step}` }, () =>
            h(StepperTrigger, { 'data-testid': `trigger-${step}` }, () => h(StepperTitle, () => `Step ${step}`)))),
          h('div', { 'data-testid': 'body' }, () => `body-${current.value}`),
          h('button', {
            'type': 'button',
            'data-testid': 'pickup',
            'onClick': () => {
              steps.value = [1, 3, 4]
            },
          }, 'choose pickup'),
          h('button', {
            'type': 'button',
            'data-testid': 'add-gift',
            'onClick': () => {
              steps.value = [...steps.value, 5]
            },
          }, 'add gift'),
          h('button', {
            'type': 'button',
            'data-testid': 'next',
            'disabled': slot.isNextDisabled,
            'onClick': () => slot.nextStep(),
          }, 'Next'),
          h('button', {
            'type': 'button',
            'data-testid': 'prev',
            'disabled': slot.isPrevDisabled,
            'onClick': () => slot.prevStep(),
          }, 'Prev'),
        ],
      })
    },
  })
  return mount(App, { attachTo: document.body })
}

describe('stepper dynamic steps in a real browser', () => {
  it('re-anchors highlight, announcement and body when the active step is removed', async () => {
    const fixture = mountCheckout([1, 2, 3, 4], 2)
    try {
      await expect.poll(() => fixture.get('[role="status"]').text()).toBe('Step 2 of 4')
      expect(fixture.get('[data-testid="trigger-2"]').element.getAttribute('aria-current')).toBe('step')

      await userEvent.click(fixture.get('[data-testid="pickup"]').element as HTMLElement)

      await expect.poll(() => fixture.get('[role="status"]').text()).toBe('Step 2 of 3')
      expect(fixture.find('[data-testid="trigger-2"]').exists()).toBe(false)
      expect(fixture.get('[data-testid="trigger-3"]').element.getAttribute('aria-current')).toBe('step')
      expect(fixture.get('[data-testid="body"]').text()).toBe('body-3')

      // Next/Prev follow the surviving order across the numeric gap.
      await userEvent.click(fixture.get('[data-testid="next"]').element as HTMLElement)
      await expect.poll(() => fixture.get('[role="status"]').text()).toBe('Step 3 of 3')
      expect(fixture.get('[data-testid="body"]').text()).toBe('body-4')

      await userEvent.click(fixture.get('[data-testid="prev"]').element as HTMLElement)
      await expect.poll(() => fixture.get('[role="status"]').text()).toBe('Step 2 of 3')
      expect(fixture.get('[data-testid="body"]').text()).toBe('body-3')
    }
    finally {
      fixture.unmount()
    }
  })

  it('does not keep Next disabled after a gift step is appended at the end', async () => {
    const fixture = mountCheckout([1, 2, 3, 4], 4)
    try {
      await expect.poll(() => fixture.get('[role="status"]').text()).toBe('Step 4 of 4')
      expect((fixture.get('[data-testid="next"]').element as HTMLButtonElement).disabled).toBe(true)

      await userEvent.click(fixture.get('[data-testid="add-gift"]').element as HTMLElement)

      await expect.poll(() => fixture.get('[role="status"]').text()).toBe('Step 4 of 5')
      await expect.poll(() => (fixture.get('[data-testid="next"]').element as HTMLButtonElement).disabled).toBe(false)

      // A direct click works without first going back and forth.
      await userEvent.click(fixture.get('[data-testid="next"]').element as HTMLElement)
      await expect.poll(() => fixture.get('[role="status"]').text()).toBe('Step 5 of 5')
      expect(fixture.get('[data-testid="body"]').text()).toBe('body-5')
      expect(fixture.get('[data-testid="trigger-5"]').element.getAttribute('aria-current')).toBe('step')
    }
    finally {
      fixture.unmount()
    }
  })
})
