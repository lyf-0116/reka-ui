<script lang="ts">
import type { Ref } from 'vue'
import type { DataOrientation, Direction } from '../shared/types'
import type { PrimitiveProps } from '@/Primitive'
import { useMutationObserver, useVModel } from '@vueuse/core'
import { computed, ref, toRefs, watchPostEffect } from 'vue'
import { Primitive } from '@/Primitive'
import { createRekaContext, useDirection, useForwardExpose, useTranslations } from '@/shared'

export interface StepperOrderedStep {
  element: HTMLElement
  /** The `step` prop value that identifies the item (used for `v-model`). */
  value: number
  /** The item's own `disabled` prop, read live so prop updates are observed. */
  disabled: boolean
}

export interface StepperRootContext {
  modelValue: Ref<number | undefined>
  changeModelValue: (value: number) => void
  orientation: Ref<DataOrientation>
  dir: Ref<Direction>
  linear: Ref<boolean>
  totalStepperItems: Ref<Set<HTMLElement>>
  stepperItemValues: Map<HTMLElement, () => number>
  stepperItemDisabled: WeakMap<HTMLElement, Ref<boolean>>
  /** Registered steps sorted by their visual (document) order. */
  getOrderedSteps: () => StepperOrderedStep[]
  /** Whether a step value is reachable under the current linear rule. */
  isStepReachable: (step: number) => boolean
}

export interface StepperRootProps extends PrimitiveProps {
  /**
   * The value of the step that should be active when initially rendered. Use when you do not need to control the state of the steps.
   */
  defaultValue?: number
  /**
   * The orientation the steps are laid out.
   * Mainly so arrow navigation is done accordingly (left & right vs. up & down).
   * @defaultValue horizontal
   */
  orientation?: DataOrientation
  /**
   * The reading direction of the combobox when applicable. <br> If omitted, inherits globally from `ConfigProvider` or assumes LTR (left-to-right) reading mode.
   */
  dir?: Direction
  /** The controlled value of the step to activate. Can be bound as `v-model`. */
  modelValue?: number
  /** Whether or not the steps must be completed in order. */
  linear?: boolean
  /** Customize the live announcement using the active step's one-based position and total. Set to `false` to disable the built-in live region. */
  announce?: ((step: number, total: number) => string) | false
}
export type StepperRootEmits = {
  /** Event handler called when the value changes */
  'update:modelValue': [payload: number | undefined]
}

export const [injectStepperRootContext, provideStepperRootContext]
  = createRekaContext<StepperRootContext>('StepperRoot')
</script>

<script setup lang="ts">
const props = withDefaults(defineProps<StepperRootProps>(), {
  orientation: 'horizontal',
  linear: true,
  defaultValue: 1,
  announce: undefined,
})

const emits = defineEmits<StepperRootEmits>()

defineSlots<{
  default?: (props: {
    /** Current step value */
    modelValue: number | undefined
    /** Total number of steps */
    totalSteps: number
    /** Whether or not the next step is disabled */
    isNextDisabled: boolean
    /** Whether or not the previous step is disabled */
    isPrevDisabled: boolean
    /** Whether or not the first step is active */
    isFirstStep: boolean
    /** Whether or not the last step is active */
    isLastStep: boolean
    /** Go to a specific step */
    goToStep: (step: number) => boolean
    /** Go to the next step */
    nextStep: () => boolean
    /** Go to the previous step */
    prevStep: () => boolean
    /** Whether or not there is a next step */
    hasNext: () => boolean
    /** Whether or not there is a previous step */
    hasPrev: () => boolean
  }) => any
}>()

const t = useTranslations()

const { dir: propDir, orientation: propOrientation, linear } = toRefs(props)
const dir = useDirection(propDir)

const totalStepperItems = ref<Set<HTMLElement>>(new Set())
const stepperItemValues = new Map<HTMLElement, () => number>()
const stepperItemDisabled = new WeakMap<HTMLElement, Ref<boolean>>()

const modelValue = useVModel(props, 'modelValue', emits, {
  defaultValue: props.defaultValue,
  passive: (props.modelValue === undefined) as false,
})

const totalSteps = computed(() => totalStepperItems.value.size)
const announcement = ref('')

/**
 * The registered triggers as live entries, sorted by document (visual) order.
 * Triggers register in mount order, which can differ from their step order or
 * from DOM order after keyed moves inside nested components.
 */
function getOrderedSteps(): StepperOrderedStep[] {
  const elements = Array.from(totalStepperItems.value)
  elements.sort((a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
  const steps: StepperOrderedStep[] = []
  for (const element of elements) {
    const value = stepperItemValues.get(element)?.()
    if (typeof value !== 'number' || Number.isNaN(value))
      continue
    steps.push({
      element,
      value,
      disabled: stepperItemDisabled.get(element)?.value ?? false,
    })
  }
  return steps
}

// Bumped by the mutation observer when nodes move without the registration Set
// changing (keyed moves / trigger element replacement); the computed below then
// re-sorts against the live DOM order.
const domOrderTick = ref(0)

// Reactive mirror so computeds and effects re-run when registration, step
// values, disabled props or DOM order change.
const orderedSteps = computed(() => {
  void domOrderTick.value
  return getOrderedSteps()
})
// The `step` value is the stable identity bound to `v-model`; ordering by value
// generalises the historical `modelValue ± 1` lookup so helpers still walk the
// rendered flow when hardcoded numbers leave gaps after steps are removed
// (e.g. [1, 3, 4] once the address step 2 is dropped).
const valueOrderedSteps = computed(() => [...orderedSteps.value].sort((a, b) => a.value - b.value))

// One-based position in the visual order; `0` when the active value is absent.
const currentPosition = computed(() => orderedSteps.value.findIndex(step => step.value === modelValue.value) + 1)

const isFirstStep = computed(() => orderedSteps.value.length > 0 && currentPosition.value === 1)
const isLastStep = computed(() => orderedSteps.value.length > 0 && currentPosition.value === orderedSteps.value.length)

function updateAnnouncement() {
  const orderedItems = orderedSteps.value
  const step = currentPosition.value
  if (!step || props.announce === false) {
    announcement.value = ''
    return
  }
  // Anything that is not a function (e.g. a bare `announce` attribute cast to `true`) uses the default text.
  const custom = typeof props.announce === 'function' ? props.announce(step, orderedItems.length) : undefined
  announcement.value = custom ?? t('stepperAnnouncement', { step, total: orderedItems.length })
}

watchPostEffect(updateAnnouncement)

// A step block can be removed while it is the active one (e.g. the address
// step disappears when pickup is selected). Nothing else moves `modelValue`,
// which would leave the highlight, live region and consumer panel pointing at
// a step that no longer exists. Re-anchor to the next surviving step in value
// order (the previous one when the removed step was last) so all surfaces read
// the same cell. The flag avoids snapping during the initial registration
// cascade, where triggers mount before their neighbours.
let currentValueRegistered = false
function reconcileCurrentStep() {
  const steps = getOrderedSteps()
  if (steps.length === 0)
    return
  if (steps.some(step => step.value === modelValue.value)) {
    currentValueRegistered = true
    return
  }
  if (!currentValueRegistered)
    return

  const byValue = [...steps].sort((a, b) => a.value - b.value)
  const staleValue = modelValue.value
  const successor = staleValue === undefined ? undefined : byValue.find(step => step.value > staleValue)
  const predecessor = staleValue === undefined ? undefined : [...byValue].reverse().find(step => step.value < staleValue)
  const target = successor ?? predecessor ?? byValue[0]
  if (target && target.value !== staleValue)
    modelValue.value = target.value
}
watchPostEffect(reconcileCurrentStep)

/**
 * Linear reachability shared by the item's focusability and the trigger's
 * press guard: already reached (lower value-order index) steps and the single
 * next step are allowed. Falls back to the legacy numeric comparison while the
 * registration set is still empty (SSR and the first client render).
 */
function isStepReachable(step: number) {
  const byValue = valueOrderedSteps.value
  const currentIndex = byValue.findIndex(item => item.value === modelValue.value)
  const stepIndex = byValue.findIndex(item => item.value === step)
  if (currentIndex !== -1 && stepIndex !== -1)
    return stepIndex <= currentIndex || stepIndex === currentIndex + 1
  return step <= (modelValue.value ?? 1) || step === (modelValue.value ?? 1) + 1
}

function goToStep(step: number) {
  if (typeof step !== 'number' || Number.isNaN(step) || step < 1)
    return false

  const byValue = valueOrderedSteps.value
  const targetIndex = byValue.findIndex(item => item.value === step)
  // A step without a registered trigger cannot be activated; never store a
  // value that no rendered item owns (the ghost-step desync).
  if (targetIndex === -1)
    return false

  // Read the item's own disabled state at call time; the rendered `disabled`
  // attribute also encodes the linear limit and may describe a previous render.
  const target = byValue[targetIndex]
  if (target.disabled)
    return false

  if (linear.value) {
    const currentIndex = byValue.findIndex(item => item.value === modelValue.value)
    if (currentIndex === -1 || targetIndex > currentIndex + 1)
      return false
  }

  modelValue.value = step
  return true
}

function nextStep() {
  reconcileCurrentStep()
  const byValue = valueOrderedSteps.value
  const currentIndex = byValue.findIndex(item => item.value === modelValue.value)
  if (currentIndex === -1)
    return false
  const next = byValue[currentIndex + 1]
  return next ? goToStep(next.value) : false
}

function prevStep() {
  reconcileCurrentStep()
  const byValue = valueOrderedSteps.value
  const currentIndex = byValue.findIndex(item => item.value === modelValue.value)
  if (currentIndex <= 0)
    return false
  const previous = byValue[currentIndex - 1]
  return goToStep(previous.value)
}

function hasNext() {
  const index = valueOrderedSteps.value.findIndex(item => item.value === modelValue.value)
  return index >= 0 && index < valueOrderedSteps.value.length - 1
}

function hasPrev() {
  return valueOrderedSteps.value.findIndex(item => item.value === modelValue.value) > 0
}

const isNextDisabled = computed(() => {
  const index = valueOrderedSteps.value.findIndex(item => item.value === modelValue.value)
  if (index === -1)
    return true
  return valueOrderedSteps.value[index + 1]?.disabled ?? true
})

const isPrevDisabled = computed(() => {
  const index = valueOrderedSteps.value.findIndex(item => item.value === modelValue.value)
  if (index <= 0)
    return true
  return valueOrderedSteps.value[index - 1]?.disabled ?? false
})

provideStepperRootContext({
  modelValue,
  changeModelValue: (value: number) => {
    modelValue.value = value
  },
  orientation: propOrientation,
  dir,
  linear,
  totalStepperItems,
  stepperItemValues,
  stepperItemDisabled,
  getOrderedSteps,
  isStepReachable,
})

defineExpose({
  goToStep,
  nextStep,
  prevStep,
  modelValue,
  totalSteps,
  isNextDisabled,
  isPrevDisabled,
  isFirstStep,
  isLastStep,
  hasNext,
  hasPrev,
})

const { forwardRef, currentElement } = useForwardExpose()
// Keyed moves inside nested components do not update the root or registration set.
// The observer also covers pure DOM reorderings, which leave the Set unchanged.
function handleDomMutation() {
  domOrderTick.value++
  reconcileCurrentStep()
  updateAnnouncement()
}
useMutationObserver(currentElement, handleDomMutation, { childList: true, subtree: true })
</script>

<template>
  <Primitive
    :ref="forwardRef"
    role="group"
    :aria-label="t('stepperLabel')"
    :as="as"
    :as-child="asChild"
    :data-linear="linear ? '' : undefined"
    :data-orientation="orientation"
  >
    <slot
      :model-value="modelValue"
      :total-steps="totalStepperItems.size"
      :is-next-disabled="isNextDisabled"
      :is-prev-disabled="isPrevDisabled"
      :is-first-step="isFirstStep"
      :is-last-step="isLastStep"
      :go-to-step="goToStep"
      :next-step="nextStep"
      :prev-step="prevStep"
      :has-next="hasNext"
      :has-prev="hasPrev"
    />

    <div
      v-if="announce !== false"
      aria-live="polite"
      aria-atomic="true"
      role="status"
      :style="{
        transform: 'translateX(-100%)',
        position: 'absolute',
        pointerEvents: 'none',
        opacity: 0,
        margin: 0,
      }"
    >
      {{ announcement }}
    </div>
  </Primitive>
</template>
