import { createContext, useContext } from 'react'
import { useOutletContext } from 'react-router'
import type { Session, Summary } from '@trace-harbor/contracts'

export const SessionContext = createContext<Session | undefined>(undefined)
export const MotionContext = createContext({ reduced: false, preference: false, toggle: () => {} })
export function useSession() { return useContext(SessionContext)! }
export function useMotion() { return useContext(MotionContext) }
export function useRepo() { return useOutletContext<Summary>() }
