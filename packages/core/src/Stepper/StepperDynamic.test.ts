import userEvent from '@testing-library/user-event'
import { render } from '@testing-library/vue'
import { describe, expect, it } from 'vitest'
import { computed, defineComponent, ref } from 'vue'
import { useTestKbd } from '@/shared'
import { StepperItem, StepperRoot, StepperTrigger } from '.'

const kbd = useTestKbd()

/**
 * Checkout-style dynamic stepper from the task scenario.
 *
 * Hardcoded step values model the page's fixed step numbers:
 *   1 收货方式 (delivery method)
 *   2 收货地址 (address, removed entirely when pickup is chosen)
 *   3 支付方式 (payment)
 *   4 确认订单 (review)
 *   5 赠品 (gift, appended at the end for gift orders)
 *
 * Choosing pickup turns [1, 2, 3, 4] into [1, 3, 4] (three steps with a
 * numeric gap); adding a gift turns it into [1, 2, 3, 4, 5] (five steps).
 * Two independently drawn progress bars read the current one-based ordinal
 * from the page-owned step list, the way the external bars in the real page do.
 */
function createCheckoutFixture() {
  const delivery = ref<'delivery' | 'pickup'>('delivery')
  const gift = ref(false)
  const current = ref(1)
  const rootRef = ref<any>(null)

  const baseSteps = [
    { step: 1, title: '收货方式' },
    { step: 2, title: '收货地址' },
    { step: 3, title: '支付方式' },
    { step: 4, title: '确认订单' },
  ]

  const steps = computed(() => {
    const list = baseSteps.filter(item => !(delivery.value === 'pickup' && item.step === 2))
    if (gift.value)
      list.push({ step: 5, title: '赠品' })
    return list
  })

  const ordinal = computed(() => Math.max(0, steps.value.findIndex(item => item.step === current.value) + 1))

  const Checkout = defineComponent({
    setup() {
      return { delivery, gift, current, steps, ordinal, rootRef }
    },
    template: `
      <StepperRoot ref="rootRef" v-model="current" linear data-testid="stepper"
        v-slot="{ nextStep, prevStep, goToStep, isNextDisabled, isPrevDisabled }">
        <div data-testid="external-bar-a">{{ ordinal }}/{{ steps.length }}</div>
        <div data-testid="external-bar-b" :data-ordinal="ordinal" :data-total="steps.length">bar {{ ordinal }} of {{ steps.length }}</div>
        <StepperItem
          v-for="item in steps"
          :key="item.step"
          :step="item.step"
          :data-testid="\`item-\${item.step}\`"
        >
          <StepperTrigger :data-testid="\`trigger-\${item.step}\`">{{ item.title }}</StepperTrigger>
        </StepperItem>
        <div data-testid="body">
          <div v-if="current === 1" data-testid="panel-method">
            收货方式
            <button type="button" data-testid="choose-pickup-method" @click="delivery = 'pickup'">选自提</button>
          </div>
          <div v-else-if="current === 2" data-testid="panel-address">
            收货地址
            <button type="button" data-testid="choose-pickup-address" @click="delivery = 'pickup'">改选自提</button>
          </div>
          <div v-else-if="current === 3" data-testid="panel-payment">支付方式</div>
          <div v-else-if="current === 4" data-testid="panel-review">确认订单</div>
          <div v-else-if="current === 5" data-testid="panel-gift">赠品</div>
        </div>
        <button type="button" data-testid="next" :disabled="isNextDisabled" @click="nextStep()">下一步</button>
        <button type="button" data-testid="prev" :disabled="isPrevDisabled" @click="prevStep()">上一步</button>
        <button type="button" data-testid="go-3" @click="goToStep(3)">跳到支付</button>
        <button type="button" data-testid="go-4" @click="goToStep(4)">跳到确认</button>
        <button type="button" data-testid="add-gift" @click="gift = true">加赠品</button>
        <button type="button" data-testid="remove-gift" @click="gift = false">去赠品</button>
      </StepperRoot>
    `,
    components: { StepperRoot, StepperItem, StepperTrigger },
  })

  return { Checkout, delivery, gift, current, steps, ordinal, rootRef }
}

describe('stepper dynamic steps — checkout scenario', () => {
  it('re-anchors all surfaces when the active address step is removed for pickup', async () => {
    const user = userEvent.setup()
    const { Checkout, rootRef } = createCheckoutFixture()
    const view = render(Checkout)
    const { getByTestId, getByRole, queryByTestId } = view

    // Walk to the address step (hardcoded value 2) through the linear Next button.
    await user.click(getByTestId('next'))
    expect(getByTestId('panel-address')).toBeVisible()
    expect(getByTestId('trigger-2')).toHaveAttribute('aria-current', 'step')
    expect(getByRole('status')).toHaveTextContent('Step 2 of 4')

    // The user changes the delivery method to pickup while parked on address.
    await user.click(getByTestId('choose-pickup-address'))

    // The removed step must not leave a ghost current: body, highlight and the
    // live region all move to the surviving cell at the same ordinal (payment, 2/3).
    expect(queryByTestId('panel-address')).toBeNull()
    expect(getByTestId('panel-payment')).toBeVisible()
    expect(getByTestId('trigger-3')).toHaveAttribute('aria-current', 'step')
    expect(getByTestId('item-3')).toHaveAttribute('data-state', 'active')
    expect(queryByTestId('trigger-1')?.getAttribute('aria-current')).toBeNull()
    expect(queryByTestId('trigger-4')?.getAttribute('aria-current')).toBeNull()
    expect(getByRole('status')).toHaveTextContent('Step 2 of 3')
    expect(getByTestId('external-bar-a')).toHaveTextContent('2/3')
    expect(getByTestId('external-bar-b')).toHaveAttribute('data-ordinal', '2')
    expect(getByTestId('external-bar-b')).toHaveAttribute('data-total', '3')
    // External consumers holding a template ref see the same synced value/count.
    expect(rootRef.value?.modelValue).toBe(3)
    expect(rootRef.value?.totalSteps).toBe(3)

    // Next walks the surviving order across the hardcoded numeric gap.
    const next = getByTestId('next') as HTMLButtonElement
    expect(next).toBeEnabled()
    await user.click(next)
    expect(getByTestId('trigger-4')).toHaveAttribute('aria-current', 'step')
    expect(getByTestId('panel-review')).toBeVisible()
    expect(getByRole('status')).toHaveTextContent('Step 3 of 3')
    expect(getByTestId('external-bar-a')).toHaveTextContent('3/3')
    expect(rootRef.value?.modelValue).toBe(4)

    // Previous lands on the real preceding surviving step (value 3), not the
    // removed numeric slot (value 2).
    await user.click(getByTestId('prev'))
    expect(getByTestId('trigger-3')).toHaveAttribute('aria-current', 'step')
    expect(getByTestId('panel-payment')).toBeVisible()
    expect(getByRole('status')).toHaveTextContent('Step 2 of 3')
    await user.click(getByTestId('prev'))
    expect(getByTestId('trigger-1')).toHaveAttribute('aria-current', 'step')
    expect(getByTestId('panel-method')).toBeVisible()
    expect(getByRole('status')).toHaveTextContent('Step 1 of 3')
    expect(getByTestId('external-bar-a')).toHaveTextContent('1/3')
  })

  it('keeps the linear no-forward-jump rule after steps are removed', async () => {
    const user = userEvent.setup()
    const { Checkout } = createCheckoutFixture()
    const { getByTestId } = render(Checkout)

    await user.click(getByTestId('next'))
    await user.click(getByTestId('choose-pickup-address'))
    // Re-anchored to payment (value 3, ordinal 2 of [1, 3, 4]).
    expect(getByTestId('trigger-3')).toHaveAttribute('aria-current', 'step')

    // Back to the first surviving step.
    await user.click(getByTestId('prev'))
    await user.click(getByTestId('prev'))
    expect(getByTestId('trigger-1')).toHaveAttribute('aria-current', 'step')

    // The hardcoded last step (value 4) is two positions ahead in the reduced
    // list and must stay unreachable in linear mode.
    expect(getByTestId('trigger-4')).toHaveAttribute('disabled')
    await user.click(getByTestId('go-4'))
    expect(getByTestId('trigger-1')).toHaveAttribute('aria-current', 'step')

    // The immediate next surviving cell (value 3, crossing the removed gap) is
    // allowed, both via the helper and the trigger.
    await user.click(getByTestId('go-3'))
    expect(getByTestId('trigger-3')).toHaveAttribute('aria-current', 'step')
  })

  it('lets keyboard arrow navigation cross the gap left by a removed step', async () => {
    const user = userEvent.setup()
    const { Checkout } = createCheckoutFixture()
    const { getByTestId } = render(Checkout)

    await user.click(getByTestId('next'))
    await user.click(getByTestId('choose-pickup-address'))
    expect(getByTestId('trigger-3')).toHaveAttribute('aria-current', 'step')

    // Move focus back to the first cell, then arrow right across the gap to
    // the payment cell and activate it with Enter.
    await user.click(getByTestId('trigger-1'))
    expect(getByTestId('trigger-1')).toHaveFocus()
    await user.keyboard(kbd.ARROW_RIGHT)
    expect(getByTestId('trigger-3')).toHaveFocus()
    await user.keyboard(kbd.ENTER)
    expect(getByTestId('trigger-3')).toHaveAttribute('aria-current', 'step')
    expect(getByTestId('panel-payment')).toBeVisible()
  })

  it('enables Next immediately when a gift step is appended at the end', async () => {
    const user = userEvent.setup()
    const { Checkout } = createCheckoutFixture()
    const { getByTestId, getByRole } = render(Checkout)

    // Reach the last original step (review, value 4) in the four-step order.
    await user.click(getByTestId('next'))
    await user.click(getByTestId('next'))
    await user.click(getByTestId('next'))
    expect(getByTestId('trigger-4')).toHaveAttribute('aria-current', 'step')
    expect(getByRole('status')).toHaveTextContent('Step 4 of 4')
    expect((getByTestId('next') as HTMLButtonElement)).toBeDisabled()

    // The gift cell is appended last (value 5); the Next control must not stay
    // grey and a direct click must move to it without a back-and-forth dance.
    await user.click(getByTestId('add-gift'))
    expect(getByTestId('trigger-4')).toHaveAttribute('aria-current', 'step')
    expect(getByRole('status')).toHaveTextContent('Step 4 of 5')
    expect(getByTestId('external-bar-a')).toHaveTextContent('4/5')
    const next = getByTestId('next') as HTMLButtonElement
    expect(next).toBeEnabled()

    await user.click(next)
    expect(getByTestId('trigger-5')).toHaveAttribute('aria-current', 'step')
    expect(getByTestId('panel-gift')).toBeVisible()
    expect(getByRole('status')).toHaveTextContent('Step 5 of 5')
    expect(getByTestId('external-bar-a')).toHaveTextContent('5/5')

    // Removing the active last step re-anchors to the previous surviving cell.
    await user.click(getByTestId('remove-gift'))
    expect(getByTestId('trigger-4')).toHaveAttribute('aria-current', 'step')
    expect(getByTestId('panel-review')).toBeVisible()
    expect(getByRole('status')).toHaveTextContent('Step 4 of 4')
    expect(getByTestId('external-bar-a')).toHaveTextContent('4/4')
  })

  it('reconciles an uncontrolled default-value stepper when the active step is removed', async () => {
    const user = userEvent.setup()
    const delivery = ref<'delivery' | 'pickup'>('delivery')
    const steps = computed(() => {
      const all = [
        { step: 1, title: '方式' },
        { step: 2, title: '地址' },
        { step: 3, title: '支付' },
        { step: 4, title: '确认' },
      ]
      return delivery.value === 'pickup' ? all.filter(item => item.step !== 2) : all
    })
    const UncontrolledCheckout = defineComponent({
      setup: () => ({ delivery, steps }),
      template: `
        <StepperRoot :default-value="1" linear data-testid="stepper"
          v-slot="{ modelValue, nextStep, prevStep, isNextDisabled, isPrevDisabled }">
          <StepperItem v-for="item in steps" :key="item.step" :step="item.step"
            :data-testid="\`u-item-\${item.step}\`">
            <StepperTrigger :data-testid="\`u-trigger-\${item.step}\`">{{ item.title }}</StepperTrigger>
          </StepperItem>
          <div data-testid="u-body">
            <template v-if="modelValue === 1">方式</template>
            <template v-else-if="modelValue === 2">
              地址
              <button type="button" data-testid="u-pickup" @click="delivery = 'pickup'">自提</button>
            </template>
            <template v-else-if="modelValue === 3">支付</template>
            <template v-else-if="modelValue === 4">确认</template>
          </div>
          <button type="button" data-testid="u-next" :disabled="isNextDisabled" @click="nextStep()">下一页</button>
          <button type="button" data-testid="u-prev" :disabled="isPrevDisabled" @click="prevStep()">上一页</button>
        </StepperRoot>
      `,
      components: { StepperRoot, StepperItem, StepperTrigger },
    })

    const { getByTestId, getByRole } = render(UncontrolledCheckout)
    await Promise.resolve()

    // Server/first-paint contract: the default lands on step 1.
    expect(getByTestId('u-trigger-1')).toHaveAttribute('aria-current', 'step')
    expect(getByRole('status')).toHaveTextContent('Step 1 of 4')

    await user.click(getByTestId('u-next'))
    expect(getByTestId('u-trigger-2')).toHaveAttribute('aria-current', 'step')
    expect(getByTestId('u-body')).toHaveTextContent('地址')

    await user.click(getByTestId('u-pickup'))

    // Uncontrolled internal state is re-anchored too: highlight, announcement
    // and the slot-driven body all agree on the payment cell (2 of 3).
    expect(getByTestId('u-trigger-3')).toHaveAttribute('aria-current', 'step')
    expect(getByRole('status')).toHaveTextContent('Step 2 of 3')
    expect(getByTestId('u-body')).toHaveTextContent('支付')
    expect(getByTestId('u-next')).toBeEnabled()

    await user.click(getByTestId('u-next'))
    expect(getByTestId('u-trigger-4')).toHaveAttribute('aria-current', 'step')
    expect(getByRole('status')).toHaveTextContent('Step 3 of 3')
  })
})
