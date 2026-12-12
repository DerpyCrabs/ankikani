import { controllerView, list, modelOwner, view } from 'effectweb'
import { createSelect, SelectItem, SelectPopup, SelectTrigger } from '@effectweb/base-ui/select'
import ChevronDown from '@effectweb/lucide/icons/chevron-down'

type Props = {
  label: string
  value: string
  options: { value: string; label: string; detail?: string }[]
  onOpen?: () => void
  required?: boolean
  onChoose: (value: string) => void
}

export const Choice = controllerView(
  {
    controller(props: Props) {
      const owner = modelOwner({ props })
      const select = createSelect<string>({
        value: props.value,
        onOpenChange: open => { if (open) owner.read().props.onOpen?.() },
        onValueChange: value => { if (value !== null) owner.read().props.onChoose(value) },
        itemToStringLabel: value => owner.read().props.options.find(item => item.value === value)?.label ?? value,
      })
      owner.own(select.lifetime)
      return {
        source: owner.source,
        lifetime: owner,
        select,
        receive(next: Props) {
          owner.patch({ props: next })
          select.sync({ value: next.value })
        },
      }
    },
  },
  view(({ props, actions: { select } }) => {
    return <>
      <SelectTrigger select={select} role="combobox" aria-required={props.required} aria-label={props.label} class="choice-trigger field-control">
        <span>{props.options.find(item => item.value === props.value)?.label ?? props.value}</span><ChevronDown class="size-4 shrink-0" />
      </SelectTrigger>
      <SelectPopup select={select} aria-label={props.label} class="choice-popup" alignItemWithTrigger={false} align="start" sideOffset={5}>
        {list(props.options, item => item.value, item => <SelectItem select={select} value={item.value} class="choice-option">{item.label}{item.detail ? <small class="ml-2 text-[var(--muted)]">{item.detail}</small> : null}</SelectItem>)}
      </SelectPopup>
    </>
  }),
)
