// Every change to the database, in order. Once released, a change is never edited or removed.

import type { Migration } from 'kysely/migration'
import * as start from './0001-start.ts'
import * as people from './0002-people.ts'
import * as types from './0003-types.ts'
import * as entries from './0004-entries.ts'
import * as views from './0005-views.ts'
import * as log from './0006-log.ts'
import * as notes from './0007-notes.ts'
import * as files from './0008-files.ts'
import * as history from './0009-history.ts'
import * as home from './0010-home.ts'
import * as settings from './0011-settings.ts'
import * as languages from './0012-languages.ts'
import * as translations from './0013-translations.ts'
import * as sending from './0014-sending.ts'
import * as sends from './0015-sends.ts'
import * as sentCells from './0016-sent-cells.ts'
import * as calendar from './0017-calendar.ts'
import * as spelling from './0018-spelling.ts'
import * as boards from './0019-boards.ts'
import * as oneName from './0020-names-in-one-language.ts'
import * as downloads from './0021-downloads.ts'
import * as languageFiles from './0022-language-files.ts'
import * as writers from './0023-writers.ts'
import * as collections from './0024-collections.ts'
import * as logOnce from './0025-log-once.ts'

export const migrations: Record<string, Migration> = {
  '0001-start': start,
  '0002-people': people,
  '0003-types': types,
  '0004-entries': entries,
  '0005-views': views,
  '0006-log': log,
  '0007-notes': notes,
  '0008-files': files,
  '0009-history': history,
  '0010-home': home,
  '0011-settings': settings,
  '0012-languages': languages,
  '0013-translations': translations,
  '0014-sending': sending,
  '0015-sends': sends,
  '0016-sent-cells': sentCells,
  '0017-calendar': calendar,
  '0018-spelling': spelling,
  '0019-boards': boards,
  '0020-names-in-one-language': oneName,
  '0021-downloads': downloads,
  '0022-language-files': languageFiles,
  '0023-writers': writers,
  '0024-collections': collections,
  '0025-log-once': logOnce,
}
