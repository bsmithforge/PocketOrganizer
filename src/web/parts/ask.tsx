// A question before leaving what can't be saved, in the app's own words rather than the browser's.
// Stays in the signed-in shell, like the notices, so that any screen can ask.

import { useEffect, useRef, useState } from 'react'
import { Button } from './button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './dialog.tsx'

interface Question {
  title: string
  text: string
  /** Staying, which is the safe choice and has the focus. */
  stay: string
  leave: string
}

let show: ((question: Question, answer: (leave: boolean) => void) => void) | undefined

/** Says whether to leave. Without the shell, as in tests of one part, it is the browser that asks. */
export function askFirst(question: Question): Promise<boolean> {
  if (!show) return Promise.resolve(confirm(`${question.title}\n\n${question.text}`))
  return new Promise(resolve => show!(question, resolve))
}

export function Questions() {
  const [asked, setAsked] = useState<{ question: Question; answer: (leave: boolean) => void }>()
  const [open, setOpen] = useState(false)
  const stay = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    show = (question, answer) => {
      setAsked(before => {
        before?.answer(false)
        return { question, answer }
      })
      setOpen(true)
    }
    return () => {
      show = undefined
    }
  }, [])
  const answer = (leave: boolean) => {
    asked?.answer(leave)
    setAsked(asked && { ...asked, answer: () => {} })
    setOpen(false)
  }
  if (!asked) return null
  const { question } = asked
  return (
    <Dialog open={open} onOpenChange={open => !open && answer(false)}>
      <DialogContent showCloseButton={false} role="alertdialog" initialFocus={stay}>
        <DialogHeader>
          <DialogTitle className="leading-snug break-words">{question.title}</DialogTitle>
          <DialogDescription>{question.text}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="destructive" onClick={() => answer(true)}>
            {question.leave}
          </Button>
          {/* Where the focus starts, so that Enter keeps what was written. */}
          <Button ref={stay} onClick={() => answer(false)}>
            {question.stay}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
