import { createContext } from 'react'

// Selection stays out of the React Flow nodes array so opening or closing the
// detail drawer does not replace node objects and reset measured dimensions.
export const MapSelectionContext = createContext('')
