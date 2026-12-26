import type { Undos } from './actions/file-steps.ts'
import type { Holding } from './actions/held.ts'
import type { Imports } from './actions/import-bring.ts'
import type { Openings } from './actions/openings.ts'
import type { Database } from './data/database.ts'
import type { Sessions } from './data/sign-in.ts'
import type { Storage } from './data/storage.ts'
import type { Themes } from './data/themes.ts'

/** What actions work with. */
export interface Tools {
  db: Database
  sessions: Sessions
  /** The public address, or empty if nobody has set it. */
  address: string
  files: Storage
  themes: Themes
  openings: Openings
  /** Undo of each file that was saved a moment ago. */
  undos: Undos
  /** The most that one file can have, in bytes. */
  mostUpload: number
  /** What was sent to be brought in, while someone looks at what it would do. */
  held: Holding
  /** The most that can be brought in at once, in bytes. */
  mostImport: number
  /** Which places are reading a zip now, and Undo of each one brought in a moment ago. */
  imports: Imports
}
