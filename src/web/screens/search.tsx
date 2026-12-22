// Searching through everything someone can see.

import { useNavigate, useSearch } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import type { SearchResult } from '../../shared/entries.ts'
import type { EntryType } from '../../shared/types.ts'
import { useTypes } from '../api.ts'
import { CardRow } from '../card/card.tsx'
import { useRow } from '../card/words.ts'
import { SearchBox } from '../list/search-box.tsx'
import { ProblemText } from '../parts/form.tsx'
import { ShowMore, useList } from '../parts/list.tsx'
import { panel } from '../parts/panel.tsx'
import { languageName } from '../text/format.ts'
import { Page } from './shell.tsx'

export function SearchScreen() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { text = '' } = useSearch({ from: '/inside/search' })
  const { data: types = [] } = useTypes()
  const list = useList<SearchResult>('search', `/search?${new URLSearchParams({ text, compact: 'true' })}`, text !== '')
  return (
    <Page title={t('search.title')}>
      <div className="flex flex-col gap-2">
        <SearchBox
          large
          text={text}
          label={t('search.box')}
          onChange={text => navigate({ to: '/search', search: text ? { text } : {}, replace: true })}
        />
        <p className="text-sm text-muted-foreground">{t('search.hint')}</p>
      </div>
      <ProblemText error={list.error} />
      {text && list.items?.length === 0 && <p role="status">{t('search.nothing')}</p>}
      {text && list.items && list.items.length > 0 && (
        <ul {...panel('list', 'overflow-hidden')}>
          {list.items.map(each => {
            const type = types.find(({ id }) => id === each.type)
            return (
              <li
                key={each.id}
                data-slot="line"
                className="flex px-4 py-2.5 focus-within:bg-muted/60 hover:bg-muted/60"
              >
                {type && <Found result={each} type={type} />}
              </li>
            )
          })}
        </ul>
      )}
      {text && <ShowMore list={list} />}
    </Page>
  )
}

/** Its card, with where the words are below it. */
function Found({ result, type }: { result: SearchResult; type: EntryType }) {
  const { t } = useTranslation()
  const { id, title, found, card = { values: {}, linked: [], files: [], extra: [] } } = result
  const { picture, line } = useRow(card, type)
  return (
    <CardRow
      {...{ id, title, type, picture, line }}
      // Where the words were found.
      language={found?.language}
      end={<span className="shrink-0 self-start text-sm text-muted-foreground">{type.name}</span>}
    >
      {found && (
        <span className="line-clamp-2 text-[13px] break-words text-muted-foreground">
          {found.language ? (
            <>
              {found.field
                ? t('search.foundIn', { field: found.field, language: languageName(found.language) })
                : t('search.foundInNoteIn', { language: languageName(found.language) })}{' '}
              <span lang={found.language}>{found.text}</span>
            </>
          ) : found.field ? (
            t('search.found', { field: found.field, text: found.text })
          ) : (
            t('search.foundInNote', { text: found.text })
          )}
        </span>
      )}
    </CardRow>
  )
}
