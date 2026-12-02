'use client'
import { useTransition, type FormEvent } from 'react'

/** React 19 clears uncontrolled fields after a form action runs, which wipes what the user typed when validation fails.
 *  This submits the same FormData through the action without that automatic reset; forms clear themselves explicitly on success. */
export function useKeepInput(dispatch: (form: FormData) => void) {
  const [pending, start] = useTransition()
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    start(() => { dispatch(data) })
  }
  return { onSubmit, pending }
}
