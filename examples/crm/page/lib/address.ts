import { useMemo, useSyncExternalStore } from 'react'

type Query = Readonly<Record<string, string>>

/** What the address says is on the screen, so that a link, a reload and the back button show the same. */
export interface Address {
  /** Such as `deals`. */
  readonly page: string
  /** The id of the open record, or `new` while one is added. */
  readonly opened?: string | undefined
  /** How the list is filtered and sorted, such as `{ stage: 'won' }`. */
  readonly query?: Query
}

/** `Order lines` as it stands in an address. */
export const pageAddress = (name: string) => name.toLowerCase().replaceAll(' ', '-')

/** The address as a link, such as `#/deals/new?stage=won`. */
export const linkTo = ({ page, opened, query = {} }: Address): string => {
  const path = ['#', page, ...(opened === undefined ? [] : [opened])].map(encodeURI).join('/')
  const asked = new URLSearchParams(query).toString()
  return asked ? `${path}?${asked}` : path
}

export const readAddress = (hash: string): Required<Omit<Address, 'opened'>> & Pick<Address, 'opened'> => {
  const [path = '', asked = ''] = hash.split('?')
  const [, page = '', opened] = path.split('/')
  return { page, opened: opened || undefined, query: Object.fromEntries(new URLSearchParams(asked)) }
}

const watch = (changed: () => void) => {
  addEventListener('hashchange', changed)
  return () => removeEventListener('hashchange', changed)
}

export const useAddress = () => {
  const hash = useSyncExternalStore(watch, () => location.hash)
  return useMemo(() => readAddress(hash), [hash])
}

/** Goes there without a way back to what is open now, such as a form that is done. */
export const goInstead = (address: Address): void => location.replace(linkTo(address))

export const goTo = (address: Address): void => {
  location.hash = linkTo(address)
}
