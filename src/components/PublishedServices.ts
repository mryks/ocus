import { createContext } from 'react'
import type { Catalog } from '../domain/content'

// Undefined is used by the isolated development/preview apps with their own APIs.
export const PublishedServices = createContext<{ catalog: Catalog | null; reviewModuleIds: string[] } | undefined>(undefined)
