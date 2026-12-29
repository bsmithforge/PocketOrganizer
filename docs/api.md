<!-- Made from the code by a test. To make it again: npm run api -->

# The API

Everything the interface does goes through this, so other programs can do the same. It is made from the code, and a test fails when it is out of date. A running app gives the same for tools, as OpenAPI, at `/api/v1/openapi.json`.

**It may still change,** until there are tokens for other programs. For now, a program signs in like a person does.

- **Every address** starts with `/api/v1`. What is sent and what comes back is JSON, apart from files.
- **Signing in:** send `POST /session`, then send the cookies it gives with every request.
- **A name that isn't listed here is refused,** so a misspelled one is never ignored.
- **Something you can't see** gives the same answer as something that doesn't exist: `not_found`.
- **Anything that goes wrong** gives a list of [Problems](#problems), each with a code for programs and a sentence for people.
- **Lists come in pages.** Ask again with `next` as `after` until it is empty.
- **Changing something takes its marker,** from the copy you have. If someone else changed it since, you get `changed` and nothing is lost.
- **What a field holds** depends on its [kind](#kind). [The spec](../SPEC.md) says what each kind is for.

```sh
curl -c cookies -d '{"email": "sam@example.com", "password": "…"}' http://localhost:3000/api/v1/session
curl -b cookies http://localhost:3000/api/v1/types
```

## Addresses

### At /health

#### `GET /health`

Whether the app and its database are working.

- **For:** Everyone, also without signing in.
- **Gives:** an object (200)
  - `status`: `"ok"`.

### At /session

#### `GET /session`

Who you are, and what the interface needs to open with.

- **For:** Everyone, also without signing in.
- **Gives:** [Session](#session) (200)

#### `POST /session`

Signs you in. The session is kept in a cookie.

- **For:** Everyone, also without signing in.
- **Takes:** an object
  - `email`: text of up to 254 characters.
  - `password`: text of up to 200 characters.
- **Gives:** nothing (204)

#### `DELETE /session`

Signs you out.

- **For:** Everyone, also without signing in.
- **Gives:** nothing (204)

### At /logo

#### `GET /logo/{id}`

The logo. Its address is in the session.

- **For:** Everyone, also without signing in.
- **Gives:** a picture (200)

### At /setup

#### `POST /setup`

Sets up a new install and makes you its Owner. Works once, with the code from the log.

- **For:** Everyone, also without signing in.
- **Takes:** an object
  - `code`: text of up to 200 characters. From the log of the server.
  - `place`: text of up to 100 characters. What to call this place.
  - `name`: text of up to 100 characters. Your own name.
  - `email`: text of up to 254 characters.
  - `password`: text of up to 200 characters.
  - `timeZone`: text.
- **Gives:** nothing (204)

### At /links

#### `POST /links/check`

What an invitation or password link is for. Looking never uses it up.

- **For:** Everyone, also without signing in.
- **Takes:** an object
  - `token`: text of up to 100 characters. The end of the link, after the #.
- **Gives:** [LinkPurpose](#linkpurpose) (200)

#### `POST /links/join`

Accepts an invitation and signs you in. Someone who has an account gives its password.

- **For:** Everyone, also without signing in.
- **Takes:** an object
  - `token`: text of up to 100 characters. The end of the link, after the #.
  - `name`: text of up to 100 characters, optional.
  - `password`: text of up to 200 characters.
- **Gives:** nothing (204)

#### `POST /links/new-password`

Sets a new password with a link, and signs you in.

- **For:** Everyone, also without signing in.
- **Takes:** an object
  - `token`: text of up to 100 characters. The end of the link, after the #.
  - `password`: text of up to 200 characters.
- **Gives:** nothing (204)

### At /openapi.json

#### `GET /openapi.json`

This description, for tools that read OpenAPI.

- **For:** Everyone, also without signing in.
- **Gives:** an object with anything under each name (200)

### At /members

#### `GET /members`

Everyone here, in the order they joined.

- **For:** Those with the permission "people".
- **After the question mark:**
  - `after`: text of up to 100 characters, optional. The "next" of the page before.
  - `limit`: a whole number from 1 to 100, optional, usually `50`. The most to give at once.
- **Gives:** an object (200)
  - `items`: a list of [Member](#member).
  - `next`: text or null. Ask again with this as "after" for the rest. Null at the end.

#### `GET /members/{id}`

One person.

- **For:** Those with the permission "people".
- **Gives:** [Member](#member) (200)

#### `PATCH /members/{id}`

Changes what someone may do. Nobody can give more than they have, or change themselves.

- **For:** Those with the permission "people".
- **Takes:** an object
  - `access`: [Access](#access).
  - `marker`: a whole number. From your copy of it. Refused if someone changed it since.
- **Gives:** [Member](#member) (200)

#### `DELETE /members/{id}`

Removes someone. Their name stays on their work.

- **For:** Those with the permission "people".
- **Gives:** nothing (204)

#### `POST /members/{id}/password-link`

Makes a link for a new password, which works for 7 days. The one before stops working.

- **For:** Those with the permission "people".
- **Gives:** [NewLink](#newlink) (201)

#### `DELETE /members/{id}/password-link`

Cancels that link.

- **For:** Those with the permission "people".
- **Gives:** nothing (204)

### At /invitations

#### `GET /invitations`

Invitations that nobody has used yet, also those that ran out.

- **For:** Those with the permission "people".
- **After the question mark:**
  - `after`: text of up to 100 characters, optional. The "next" of the page before.
  - `limit`: a whole number from 1 to 100, optional, usually `50`. The most to give at once.
- **Gives:** an object (200)
  - `items`: a list of [Invitation](#invitation).
  - `next`: text or null. Ask again with this as "after" for the rest. Null at the end.

#### `POST /invitations`

Invites someone. The link works once, for 7 days.

- **For:** Those with the permission "people".
- **Takes:** an object
  - `email`: text of up to 254 characters.
  - `access`: [Access](#access).
- **Gives:** [NewLink](#newlink) (201)

#### `DELETE /invitations/{id}`

Cancels an invitation.

- **For:** Those with the permission "people".
- **Gives:** nothing (204)

#### `POST /invitations/{id}/replace`

Makes a new link for an invitation. The one before stops working.

- **For:** Those with the permission "people".
- **Gives:** [NewLink](#newlink) (201)

### At /account

#### `PATCH /account`

Changes your own name, email or password. The last two need your current password.

- **For:** Anyone who is signed in, about what they can see.
- **Takes:** an object
  - `name`: text of up to 100 characters, optional.
  - `email`: text of up to 254 characters, optional.
  - `newPassword`: text of up to 200 characters, optional.
  - `password`: text of up to 200 characters, optional. The one you have now.
- **Gives:** nothing (204)

### At /types

#### `GET /types`

Every type you can see, with its fields.

- **For:** Anyone who is signed in, about what they can see.
- **Gives:** an object (200)
  - `items`: a list of [Type](#type).
  - `next`: text or null. Ask again with this as "after" for the rest. Null at the end.

#### `POST /types`

Adds a type.

- **For:** Those with the permission "types".
- **Takes:** an object
  - `key`: text, optional.
  - `name`: text of up to 100 characters.
  - `plural`: text of up to 100 characters.
  - `icon`: text. The name of an icon, or an emoji.
  - `color`: one of `"gray"`, `"red"`, `"orange"`, `"yellow"`, `"green"`, `"teal"`, `"blue"`, `"indigo"`, `"purple"`, `"pink"`.
  - `private`: true or false. Only for Owners and the people who were picked.
  - `guidance`: text of up to 10,000 characters, optional. Advice for whoever writes the entries.
  - `languages`: true or false, optional. Whether its entries are written in several languages.
  - `language`: text, optional. The code of the language it is written in first. The default language if left out.
  - `sending`: true or false, optional. Whether its entries are sent somewhere, with a grid of where each one goes.
  - `channels`: a list of objects, optional. Where its entries usually go, in order.
    - `id`: text. The ID of a channel.
    - `since`: null, optional. Null gives a new channel to the entries that are there already too. Left out, it is for entries added from now on.
  - `calendar`: true or false, optional. Whether its dates are on the calendar.
  - `dates`: a list of objects, optional. Which of its dates are on the calendar. They are kept while the calendar is off.
    - `field`: text. A field with a date, or a date and time, by its ID or key, or its name if it is new.
    - `end`: text or null, optional. Another field of the same kind, where it ends.
    - `place`: text or null, optional. A field of short text that says where it is.
    - `yearly`: true or false, optional. Whether it comes back on the same day every year, such as a birthday.
  - `lanes`: text of up to 200 characters or null, optional. The single choice field whose options are the lanes of its boards, by its ID or key, or its name if it is new. Null goes back to the field that shows as steps, or else the first.
  - `languageFiles`: one of `"each_language"`, `"first_language_first"`, optional. How its entries are written as files in several languages: one file for each language, the default, or every language in one file, the first language first. Kept while it has no languages.
  - `fields`: a list of [FieldInput](#fieldinput).
- **Gives:** [Type](#type) (201)

#### `GET /types/{id}`

One type.

- **For:** Anyone who is signed in, about what they can see.
- **Gives:** [Type](#type) (200)

#### `PATCH /types/{id}`

Changes a type. Send every field it should have, because one that is left out is refused unless it was deleted for good.

- **For:** Those with the permission "types".
- **Takes:** an object
  - `key`: text, optional.
  - `name`: text of up to 100 characters, optional.
  - `plural`: text of up to 100 characters, optional.
  - `icon`: text, optional. The name of an icon, or an emoji.
  - `color`: one of `"gray"`, `"red"`, `"orange"`, `"yellow"`, `"green"`, `"teal"`, `"blue"`, `"indigo"`, `"purple"`, `"pink"`, optional.
  - `private`: true or false, optional. Only for Owners and the people who were picked.
  - `guidance`: text of up to 10,000 characters, optional.
  - `languages`: true or false, optional. Whether its entries are written in several languages.
  - `language`: text, optional. The code of the language it is written in first. The default language if left out.
  - `sending`: true or false, optional. Whether its entries are sent somewhere, with a grid of where each one goes.
  - `channels`: a list of objects, optional. Where its entries usually go, in order.
    - `id`: text. The ID of a channel.
    - `since`: null, optional. Null gives a new channel to the entries that are there already too. Left out, it is for entries added from now on.
  - `calendar`: true or false, optional. Whether its dates are on the calendar.
  - `dates`: a list of objects, optional. Which of its dates are on the calendar. They are kept while the calendar is off.
    - `field`: text. A field with a date, or a date and time, by its ID or key, or its name if it is new.
    - `end`: text or null, optional. Another field of the same kind, where it ends.
    - `place`: text or null, optional. A field of short text that says where it is.
    - `yearly`: true or false, optional. Whether it comes back on the same day every year, such as a birthday.
  - `lanes`: text of up to 200 characters or null, optional. The single choice field whose options are the lanes of its boards, by its ID or key, or its name if it is new. Null goes back to the field that shows as steps, or else the first.
  - `languageFiles`: one of `"each_language"`, `"first_language_first"`, optional. How its entries are written as files in several languages: one file for each language, the default, or every language in one file, the first language first. Kept while it has no languages.
  - `fields`: a list of [FieldInput](#fieldinput), optional.
  - `marker`: a whole number. From your copy of it. Refused if someone changed it since.
- **Gives:** [Type](#type) (200)

#### `DELETE /types/{id}`

Deletes a type that has no entries, not even in the trash.

- **For:** Those with the permission "types".
- **Gives:** nothing (204)

#### `POST /types/{id}/extra-fields/adopt`

Gives a field that several entries have for themselves to the whole type.

- **For:** Those with the permission "types".
- **Takes:** an object
  - `ref`: text of up to 200 characters. From /types/{id}/extra-fields.
  - `marker`: a whole number. From your copy of it. Refused if someone changed it since.
- **Gives:** an object (200)
  - `type`: [Type](#type).
  - `moved`: a whole number.
  - `kept`: a whole number.

#### `POST /types/{id}/fields/{field}/convert`

Turns a field into another kind, or only shows what that would do to its values.

- **For:** Those with the permission "types".
- **Takes:** an object
  - `kind`: [Kind](#kind).
  - `unit`: text of up to 20 characters, optional.
  - `marker`: a whole number. From your copy of it. Refused if someone changed it since.
  - `apply`: true or false. False only shows what would happen.
- **Gives:** an object (200)
  - `conversion`: [Conversion](#conversion).
  - `type`: [Type](#type).

#### `DELETE /types/{id}/fields/{field}`

Deletes a hidden field and its values for good.

- **For:** Those with the permission "types".
- **After the question mark:**
  - `marker`: a whole number. From your copy of the type.
- **Gives:** nothing (204)

#### `GET /types/{id}/extra-fields`

Fields that single entries have for themselves, by which a list can be shaped too.

- **For:** Anyone who is signed in, about what they can see.
- **Gives:** an object (200)
  - `items`: a list of [ExtraPart](#extrapart).
  - `next`: text or null. Ask again with this as "after" for the rest. Null at the end.

#### `GET /types/{id}/values`

The tags or people to choose from in a condition.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `field`: text. A field with tags, or "entry:added_by" or "entry:changed_by".
  - `text`: text of up to 200 characters, optional. Words to look for.
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
- **Gives:** an object (200)
  - `items`: a list of objects.
    - `value`: text.
    - `name`: text.
    - `entries`: a whole number.
  - `next`: text or null. Ask again with this as "after" for the rest. Null at the end.

#### `POST /types/{id}/boards`

Adds a single choice field to a type, whose options are the lanes of a board, and saves the board as a view for you alone.

- **For:** Those with the permission "types".
- **Takes:** an object
  - `name`: text of up to 100 characters. Of the new field.
  - `lanes`: a list of text of up to 100 characters. What the options of the new field are called, in order.
  - `view`: text of up to 100 characters. Of the view the board is saved as.
  - `shape`: [ShapeInput](#shapeinput), optional. What else the view shows, such as its filters.
- **Gives:** [MadeBoard](#madeboard) (201)

#### `DELETE /types/{id}/boards/{view}`

Takes back a board you made with its own field within the last hour: the view goes, and the field too, unless an entry has a value in it by now. Then the field is only removed from entries, with its values kept.

- **For:** Those with the permission "types".
- **Gives:** nothing (204)

### At /search

#### `GET /search`

Entries with these words in them, the best first.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `text`: text of up to 200 characters, optional. Words to look for.
  - `types`: text, optional. The IDs of types, with commas between them. All of them if left out.
  - `title`: text, optional. "true" only looks at what entries are called.
  - `compact`: text, optional. Only the summary and first picture on each card. Ignored for titles alone.
  - `after`: text of up to 4,000 characters, optional. The "next" of the page before.
  - `limit`: a whole number from 1 to 100, optional, usually `50`. The most to give at once.
- **Gives:** an object (200)
  - `items`: a list of [Found](#found).
  - `next`: text or null. Ask again with this as "after" for the rest. Null at the end.

### At /entries

#### `GET /entries`

Entries of one type, filtered, sorted and grouped by a shape.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `type`: text. The ID of a type.
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
  - `trashed`: text, optional. "true" for what is in the trash.
  - `text`: text of up to 200 characters, optional. Words to look for.
  - `shape`: text of up to 8,000 characters, optional. A Shape, as JSON.
  - `after`: text of up to 4,000 characters, optional. The "next" of the page before.
  - `limit`: a whole number from 1 to 100, optional, usually `50`. The most to give at once.
- **Gives:** [EntryList](#entrylist) (200)

#### `POST /entries`

Adds an entry. Sending the same "once" again doesn't add another.

- **For:** Those who may change entries of that type.
- **Takes:** an object
  - `type`: text. The ID of a type.
  - `key`: text of up to 60 characters, optional. Its short name. Made from the title if left out.
  - `values`: an object with anything under each name, optional. Values by the key of their field. A link keeps what it points at that you can't see, and a text gets back the links you weren't shown, around their words.
  - `extra`: a list of [ExtraFieldInput](#extrafieldinput), optional. Fields that only this one has.
  - `once`: a UUID, optional. Made up by you. Sending the same one again adds nothing, and one sent with something else is refused.
- **Gives:** [Entry](#entry) (201)

#### `GET /entries/{id}`

One entry, in one language.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
- **Gives:** [Entry](#entry) (200)

#### `PATCH /entries/{id}`

Changes an entry in one language. Only send the values that change, and null to empty one.

- **For:** Those who may change entries of that type.
- **After the question mark:**
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
- **Takes:** an object
  - `marker`: text. From your copy of it, in the language you read it in. Refused if someone changed it since.
  - `key`: text of up to 60 characters, optional. Its short name. Made from the title if left out.
  - `values`: an object with anything under each name, optional. Values by the key of their field. A link keeps what it points at that you can't see, and a text gets back the links you weren't shown, around their words.
  - `extra`: a list of [ExtraFieldInput](#extrafieldinput), optional. Fields that only this one has.
  - `place`: an object, optional. Where it goes on the boards of its type, such as when it moves to another lane. It makes no version.
    - `after`: text of up to 100 characters or null. The ID of another entry of its type, which it comes right after, or null to come first of all.
  - `asides`: a list of objects, optional. What someone gave up for what somebody else wrote. It only goes into the history.
    - `id`: a UUID.
    - `values`: an object with anything under each name, optional. Values by the key of their field. A link keeps what it points at that you can't see, and a text gets back the links you weren't shown, around their words.
    - `extra`: a list of [ExtraFieldInput](#extrafieldinput), optional. Fields that only this one has.
- **Gives:** [Entry](#entry) (200)

#### `DELETE /entries/{id}`

Puts an entry in the trash, where it stays for 30 days.

- **For:** Those who may change entries of that type.
- **Gives:** nothing (204)

#### `POST /entries/{id}/duplicate`

Adds a copy of an entry, in every language, with its links and files. Its log, history and sends stay with the original. Sending the same "once" again doesn't add another.

- **For:** Those who may change entries of that type.
- **Takes:** an object
  - `once`: a UUID, optional. Made up by you. Sending the same one again adds nothing, and one sent with something else is refused.
- **Gives:** [Entry](#entry) (201)

#### `PUT /entries/{id}/place`

Puts an entry somewhere else on the boards of its type, among its other entries. It arranges them rather than changing it, so it makes no version, and the last place it was put in is where it stays.

- **For:** Those who may change entries of that type.
- **Takes:** an object
  - `after`: text of up to 100 characters or null. The ID of another entry of its type, which it comes right after, or null to come first of all.
- **Gives:** nothing (204)

#### `POST /entries/{id}/restore`

Takes an entry out of the trash.

- **For:** Those who may change entries of that type.
- **Gives:** nothing (204)

#### `POST /entries/{id}/delete-for-good`

Deletes an entry from the trash, with everything that belongs to it.

- **For:** Those who may change entries of that type, with the permission "purge".
- **Gives:** nothing (204)

#### `POST /entries/{id}/open`

Says that you have an entry open, and gives who else does. Ask again every 20 seconds.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
- **Gives:** [Opening](#opening) (200)

#### `DELETE /entries/{id}/open`

Says that you don't have it open any more.

- **For:** Anyone who is signed in, about what they can see.
- **Gives:** nothing (204)

#### `GET /entries/{id}/history`

Its earlier versions in one language, the newest first.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
- **Gives:** [History](#history) (200)

#### `GET /entries/{id}/history/{version}`

One version, with what it said before.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
- **Gives:** [Version](#version) (200)

#### `POST /entries/{id}/history/{version}/restore`

Goes back to a version. What it says now becomes a version as well.

- **For:** Those who may change entries of that type.
- **After the question mark:**
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
- **Takes:** an object
  - `marker`: text. From your copy of it, in the language you read it in. Refused if someone changed it since.
- **Gives:** [Entry](#entry) (200)

#### `GET /entries/{id}/linked-from`

The entries that link to this one.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `after`: text of up to 100 characters, optional. The "next" of the page before.
  - `limit`: a whole number from 1 to 100, optional, usually `50`. The most to give at once.
- **Gives:** an object (200)
  - `items`: a list of [LinkBack](#linkback).
  - `next`: text or null. Ask again with this as "after" for the rest. Null at the end.

#### `GET /entries/{id}/file`

An entry as a Markdown file, in one language, as you can see it. A copy is kept for a while, so that changes made here since are known when it comes back.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
- **Gives:** the Markdown file (200)

#### `POST /entries/{id}/file`

Saves what a Markdown file of this entry changes, all of it or none of it, the same way as changes made here. For 10 minutes, the one who saved it can take it all back.

- **For:** Those who may change entries of that type.
- **Takes:** an object
  - `file`: text. What the file says, as it is.
  - `marker`: text. From the preview of this same file. Refused if the entry changed since.
  - `keep`: an object with one of `"file"`, `"here"` under each name, optional. For each clash, by its part: keep what the file says, or what is here. Every clash needs one.
  - `unknown`: an object with one of `"keep"`, `"leave"` under each name, optional. For each name the type doesn't know: keep it as a field of this entry's own, or leave it out.
- **Gives:** [FileSaved](#filesaved) (200)

#### `POST /entries/{id}/file/preview`

What a Markdown file of this entry would change, or the mistakes that keep it out. Nothing is saved.

- **For:** Those who may change entries of that type.
- **Takes:** an object
  - `file`: text. What the file says, as it is.
- **Gives:** [FilePreview](#filepreview) (200)

#### `POST /entries/{id}/file/undo`

Takes back a Markdown file that you saved in this entry, all of it, if nothing changed since. Only for 10 minutes, and only the last one.

- **For:** Those who may change entries of that type.
- **Takes:** an object
  - `undo`: text of up to 100 characters. What saving the file gave, to take it back.
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
- **Gives:** [Entry](#entry) (200)

#### `GET /entries/{id}/story`

Its notes, readings, when it was added, edits, stage changes, sends and current plans, newest first. In another language, its edits are those of that language and of what every language shares.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `field`: text, optional. The key or the ID of one field.
  - `kind`: one of `"note"`, `"reading"`, `"edit"`, `"stage"`, `"send"`, `"plan"`, `"went"`, `"changes"`, optional. Only this kind of event. "went" is sends and plans, and "changes" is edits and stages.
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
  - `after`: text of up to 200 characters, optional. The "next" of the page before.
  - `limit`: a whole number from 1 to 100, optional, usually `50`. The most to give at once.
- **Gives:** [Story](#story) (200)

#### `GET /entries/{id}/log`

Its notes and the values of its running fields, the newest first.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `field`: text, optional. The key or the ID of one field.
  - `notes`: text, optional. "true" for only the notes.
  - `after`: text of up to 200 characters, optional. The "next" of the page before.
  - `limit`: a whole number from 1 to 100, optional, usually `50`. The most to give at once.
- **Gives:** [Log](#log) (200)

#### `POST /entries/{id}/log`

Adds a note, or a value to a running field. Sending the same "once" again doesn't add another.

- **For:** Those who may change entries of that type.
- **Takes:** an object
  - `field`: text, optional. The key or the ID of a running field. Left out for a note.
  - `at`: text of up to 40 characters, optional. When it was so: a moment, or a day such as 2026-12-15. Now if left out.
  - `value`: anything, optional. For a running field.
  - `text`: text of up to 10,000 characters, optional. A note as Markdown, or a remark beside a value. It gets back the links you weren't shown, around their words.
  - `translations`: an object with an object under each name, optional. By the code of a language, such as fr. Languages that are left out stay as they were.
  - `links`: a list of text, optional. The IDs of entries that a note links to. It keeps those that you can't see.
  - `once`: a UUID, optional. Made up by you. Sending the same one again adds nothing, and one sent with something else is refused.
- **Gives:** [LogItem](#logitem) (201)

#### `PATCH /entries/{id}/log/{item}`

Corrects something in the log. What it said before is kept.

- **For:** Those who may change entries of that type.
- **Takes:** an object
  - `marker`: a whole number. From your copy of it. Refused if someone changed it since.
  - `at`: text of up to 40 characters, optional. When it was so: a moment, or a day such as 2026-12-15. Now if left out.
  - `value`: anything, optional. For a running field.
  - `text`: text of up to 10,000 characters, optional. A note as Markdown, or a remark beside a value. It gets back the links you weren't shown, around their words.
  - `translations`: an object with an object under each name, optional. By the code of a language, such as fr. Languages that are left out stay as they were.
  - `links`: a list of text, optional. The IDs of entries that a note links to. It keeps those that you can't see.
- **Gives:** [LogItem](#logitem) (200)

#### `DELETE /entries/{id}/log/{item}`

Takes something out of the log. It can be put back.

- **For:** Those who may change entries of that type.
- **Gives:** [LogItem](#logitem) (200)

#### `POST /entries/{id}/log/{item}/restore`

Puts it back.

- **For:** Those who may change entries of that type.
- **Gives:** [LogItem](#logitem) (200)

#### `POST /entries/{id}/log/{item}/delete-for-good`

Deletes something from the log for good.

- **For:** Those who may change entries of that type, with the permission "purge".
- **Gives:** nothing (204)

#### `GET /entries/{id}/releases`

Where an entry goes, in each language: the cells of its grid. Only for types with Sending.

- **For:** Anyone who is signed in, about what they can see.
- **Gives:** [Grid](#grid) (200)

#### `PATCH /entries/{id}/releases`

Plans the given cells together. All must still be going and have the markers you saw.

- **For:** Those who may see entries of that type, with the permission "send".
- **Takes:** an object
  - `planned`: text of up to 40 characters or null. A day, such as 2026-12-16, or a moment with its offset, such as 2026-12-16T09:00:00+01:00. Null for none.
  - `cells`: a list of objects.
    - `language`: text of up to 40 characters.
    - `channel`: text of up to 100 characters.
    - `marker`: a whole number. From your copy of it, or 0 for a cell that nobody has changed yet.
- **Gives:** [Grid](#grid) (200)

#### `PATCH /entries/{id}/releases/{language}/{channel}`

Plans one cell of the grid, holds it, or says it isn't going. Anything left out stays as it is.

- **For:** Those who may see entries of that type, with the permission "send".
- **Takes:** an object
  - `marker`: a whole number. From your copy of it, or 0 for a cell that nobody has changed yet.
  - `going`: true or false, optional. False says it isn't going there, and clears its plan.
  - `planned`: text of up to 40 characters or null, optional. A day, such as 2026-12-16, or a moment with its offset, such as 2026-12-16T09:00:00+01:00. Null for none.
  - `hold`: true or false, optional. Stops it from our side, whatever its plan says.
  - `text`: text or null, optional. Text of its own for this channel, which takes Edit. Null to take the entry's again.
- **Gives:** [Release](#release) (200)

#### `GET /entries/{id}/releases/{language}/{channel}/sends`

Each time one cell of the grid went out, the newest first, with exactly what went.

- **For:** Anyone who is signed in, about what they can see.
- **Gives:** an object (200)
  - `items`: a list of [Send](#send).
  - `next`: text or null. Ask again with this as "after" for the rest. Null at the end.

#### `POST /entries/{id}/releases/{language}/{channel}/sends`

Records that one cell went out, with a copy of its shared fields, and clears its plan. Refused with what is missing when required fields are empty, unless "anyway" is true.

- **For:** Those who may see entries of that type, with the permission "send".
- **Takes:** an object
  - `marker`: a whole number. Of the cell, from the grid. 0 for one that nobody has changed yet.
  - `copied`: text of up to 100 characters, optional. The version from the post you copied. Refuses a different copy.
  - `at`: text of up to 40 characters, optional. When it went out, as a moment with its offset, such as 2026-12-16T09:00:00+01:00. Now if left out.
  - `link`: text of up to 2,000 characters or null, optional. Where it can be seen, such as the post itself.
  - `note`: text of up to 2,000 characters, optional.
  - `anyway`: true or false, optional, usually `false`. Records it even when required fields are empty, which it remembers.
- **Gives:** [Send](#send) (201)

#### `GET /entries/{id}/releases/{language}/{channel}/post`

What one cell would send now, to post it by hand: the channel's own text, or the entry's.

- **For:** Anyone who is signed in, about what they can see.
- **Gives:** [Post](#post) (200)

### At /export

#### `GET /export`

A list as you see it, or everything you can see, as a zip of Markdown files: the place’s settings, each type, each entry in every language you can read, and the files they use. A copy of each is kept for a while, so that changes made here since are known when it comes back.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `type`: text, optional. The ID of a type, for one list of it. Without it, everything you can see.
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
  - `text`: text of up to 200 characters, optional. Words to look for.
  - `shape`: text of up to 8,000 characters, optional. A Shape, as JSON.
- **Gives:** a zip (200)

### At /imports

#### `POST /imports`

Sends a zip to bring in, if you may change entries of any type, or change types, and gives what bringing it in would do. With "into", what it holds comes into that type, which you have to be able to change. Nothing is saved. It is kept for an hour, only for you.

- **For:** Those who may change entries of any type, or change types.
- **After the question mark:**
  - `into`: text of up to 100 characters, optional. The ID of the type a folder or files were dropped on, which they come into.
- **Takes:** a zip of up to MAX_IMPORT_MB
- **Gives:** [ImportPreview](#importpreview) (201)

#### `GET /imports/{id}/cards`

The cards of the last preview of a zip you sent, 50 at a time, with each entry here as it is now.

- **For:** Those who may change entries of any type, or change types.
- **After the question mark:**
  - `after`: a whole number from 0 to 1000000, optional, usually `0`. From "next" of the page before.
- **Gives:** [ImportCards](#importcards) (200)

#### `POST /imports/{id}/choices`

What bringing in a zip you sent would do, worked out again, with the choices made so far checked. Nothing is saved.

- **For:** Those who may change entries of any type, or change types.
- **Takes:** an object
  - `keep`: an object with an object with one of `"file"`, `"here"` under each name under each name, optional. For each clash, by the path of the file it is in and then its part: keep what the file says, or what is here. The path is the "file" of the change, or else the "path" of the card.
  - `unknown`: an object with an object with one of `"type"`, `"keep"`, `"leave"` under each name under each name, optional. For each name a type doesn't have, by the type's key in the zip and then the name: add it to the type, keep it on each entry, or leave it out.
  - `trash`: a list of text of up to 2,000 characters, optional. The paths of missing entries to put in the trash.
  - `shape`: an object with an object under each name, optional. For a folder brought as it is, by its type's key: changes to the type suggested for it.
  - `languages`: true or false, optional. Whether to add the languages a folder's files are in that the place doesn't have. Otherwise they stay out.
  - `past`: an object with an object with one of `"sent"`, `"not_planned"`, `"not_going"` under each name under each name, optional. For each type that asks, by its key and then the ID of a channel: where its new entries were sent before. Not planned by default.
- **Gives:** [ImportPreview](#importpreview) (200)

#### `POST /imports/{id}`

Brings in a zip you sent, as you chose, all of it or none of it, the same way as changes made here. For 10 minutes, you can take it all back.

- **For:** Those who may change entries of any type, or change types.
- **Takes:** an object
  - `marker`: text of up to 100 characters. From the preview. Refused if anything changed since.
  - `keep`: an object with an object with one of `"file"`, `"here"` under each name under each name, optional. For each clash, by the path of the file it is in and then its part: keep what the file says, or what is here. The path is the "file" of the change, or else the "path" of the card.
  - `unknown`: an object with an object with one of `"type"`, `"keep"`, `"leave"` under each name under each name, optional. For each name a type doesn't have, by the type's key in the zip and then the name: add it to the type, keep it on each entry, or leave it out.
  - `trash`: a list of text of up to 2,000 characters, optional. The paths of missing entries to put in the trash.
  - `shape`: an object with an object under each name, optional. For a folder brought as it is, by its type's key: changes to the type suggested for it.
  - `languages`: true or false, optional. Whether to add the languages a folder's files are in that the place doesn't have. Otherwise they stay out.
  - `past`: an object with an object with one of `"sent"`, `"not_planned"`, `"not_going"` under each name under each name, optional. For each type that asks, by its key and then the ID of a channel: where its new entries were sent before. Not planned by default.
- **Gives:** [ImportDone](#importdone) (200)

#### `DELETE /imports/{id}`

Lets go of a zip you sent, without bringing it in.

- **For:** Those who may change entries of any type, or change types.
- **Gives:** nothing (204)

#### `POST /imports/{id}/undo`

Takes back a zip you brought in, all of it, if nothing it touched changed since. Only for 10 minutes.

- **For:** Those who may change entries of any type, or change types.
- **Gives:** nothing (204)

### At /views

#### `GET /views`

Your own views and those that others shared. Of every type, or of one.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `type`: text, optional. The ID of a type.
- **Gives:** an object (200)
  - `items`: a list of [View](#view).
  - `next`: text or null. Ask again with this as "after" for the rest. Null at the end.

#### `POST /views`

Saves a view. Sharing it is for those who may change entries of that type.

- **For:** Anyone who is signed in, about what they can see.
- **Takes:** an object
  - `type`: text. The ID of a type.
  - `name`: text of up to 100 characters.
  - `shared`: true or false, optional, usually `false`. With everyone who can see the type.
  - `shape`: [ShapeInput](#shapeinput), optional.
- **Gives:** [View](#view) (201)

#### `PATCH /views/{id}`

Changes a view.

- **For:** Only whoever made it.
- **Takes:** an object
  - `marker`: a whole number. From your copy of it. Refused if someone changed it since.
  - `name`: text of up to 100 characters, optional.
  - `shared`: true or false, optional.
  - `shape`: [ShapeInput](#shapeinput), optional.
- **Gives:** [View](#view) (200)

#### `DELETE /views/{id}`

Deletes a view.

- **For:** Only whoever made it.
- **Gives:** nothing (204)

### At /board

#### `GET /board`

Entries of one type in the lanes of a board: the first of each lane, and how many it holds.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `type`: text. The ID of a type.
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
  - `text`: text of up to 200 characters, optional. Words to look for.
  - `shape`: text of up to 8,000 characters, optional. A Shape, as JSON. Its "lanes" says which field the lanes are.
  - `lane`: text of up to 100 characters, optional. Only this lane, after "after": the ID of an option, or "none" for the entries without one.
  - `after`: text of up to 4,000 characters, optional. The "next" of a lane.
  - `limit`: a whole number from 1 to 100, optional, usually `20`. The most to give of each lane.
- **Gives:** [Board](#board) (200)

### At /channels

#### `GET /channels`

The places things are sent, also those that were removed.

- **For:** Anyone who is signed in, about what they can see.
- **Gives:** an object (200)
  - `items`: a list of [Channel](#channel).
  - `next`: text or null. Ask again with this as "after" for the rest. Null at the end.

#### `POST /channels`

Adds a channel.

- **For:** Those with the permission "types".
- **Takes:** an object
  - `name`: text of up to 100 characters.
  - `languages`: a list of text of up to 40 characters, optional. The codes of the languages it takes. Empty for all of them.
  - `formatted`: true or false, optional, usually `true`. Whether it takes formatted text, or only plain text.
- **Gives:** [Channel](#channel) (201)

#### `PATCH /channels/{id}`

Changes a channel, removes it or brings it back. Anything left out stays as it is.

- **For:** Those with the permission "types".
- **Takes:** an object
  - `marker`: a whole number. From your copy of it. Refused if someone changed it since.
  - `name`: text of up to 100 characters, optional.
  - `languages`: a list of text of up to 40 characters, optional. The codes of the languages it takes. Empty for all of them.
  - `formatted`: true or false, optional. Whether it takes formatted text, or only plain text.
  - `removed`: true or false, optional. Hides it, with everything kept. False brings it back.
- **Gives:** [Channel](#channel) (200)

### At /sends

#### `PATCH /sends/{id}`

Corrects when something went out, its link or its note. Anything left out stays as it is.

- **For:** Those who may see entries of that type, with the permission "send".
- **Takes:** an object
  - `marker`: a whole number. From your copy of it. Refused if someone changed it since.
  - `at`: text of up to 40 characters, optional. When it went out, as a moment with its offset, such as 2026-12-16T09:00:00+01:00. Now if left out.
  - `link`: text of up to 2,000 characters or null, optional. Where it can be seen, such as the post itself.
  - `note`: text of up to 2,000 characters, optional.
- **Gives:** [Send](#send) (200)

#### `DELETE /sends/{id}`

Takes back a send that was a mistake. If it was the last, the plan it cleared comes back, unless something was planned since. Gives the cell as it is then.

- **For:** Those who may see entries of that type, with the permission "send".
- **Gives:** [Release](#release) (200)

### At /to-send

#### `GET /to-send`

What is planned to go out and has not yet, for types you can see: what is due first, then the rest by when.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `limit`: a whole number from 1 to 50, optional, usually `8`. The most to give.
- **Gives:** [ToSend](#tosend) (200)

### At /calendar

#### `GET /calendar`

What falls on some days: the dates of types on the calendar, and what is planned and was sent for types that send. Times come with up to two days to spare at each end, because the day they fall on depends on the clock of whoever reads them. Past 1000, it gives whole days, and says up to which one.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `from`: text. The first day.
  - `to`: text. The last day, at most 61 days after the first.
- **Gives:** [Calendar](#calendar) (200)

### At /several

#### `POST /several/change`

Changes the same fields of several entries, each as if alone, and says which stayed as they were and why.

- **For:** Those who may change entries of that type.
- **Takes:** an object
  - `entries`: a list of objects. Up to 100 entries.
    - `id`: text. The ID of an entry.
    - `marker`: text. From your copy of it. It stays as it is if someone changed it since.
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
  - `values`: an object with anything under each name, optional. Values by the key of their field, as for one entry. null empties one.
  - `add`: an object with a list of text of up to 200 characters under each name, optional. What to add to fields that hold a list, by the key of the field: tags, choices, or the IDs of entries.
  - `remove`: an object with a list of text of up to 200 characters under each name, optional. What to take out of fields that hold a list.
- **Gives:** [Outcome](#outcome) (200)

#### `POST /several/trash`

Puts several entries in the trash, and says which stayed out and why.

- **For:** Those who may change entries of that type.
- **Takes:** an object
  - `entries`: a list of objects. Up to 100 entries.
    - `id`: text. The ID of an entry.
    - `marker`: text. From your copy of it. It stays as it is if someone changed it since.
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
- **Gives:** [Outcome](#outcome) (200)

#### `POST /several/restore`

Takes several entries out of the trash, and says which stayed in and why.

- **For:** Those who may change entries of that type.
- **Takes:** an object
  - `entries`: a list of objects. Up to 100 entries.
    - `id`: text. The ID of an entry.
    - `marker`: text, optional. From your copy of it. It stays as it is if someone changed it since.
  - `language`: text of up to 40 characters, optional. The code of a language, such as "fr". The one the type is first written in if left out.
- **Gives:** [Outcome](#outcome) (200)

#### `POST /several/plan`

Plans the same cell of several entries for one day or moment, keeping each one's text and hold, and says which stayed as they were and why. A cell has to be going, and have the marker you saw.

- **For:** Those who may see entries of that type, with the permission "send".
- **Takes:** an object
  - `language`: text of up to 40 characters. The code of the language of the cells.
  - `channel`: text of up to 100 characters. The ID of a channel.
  - `cells`: a list of objects. Up to 100 cells, one of each entry.
    - `entry`: text. The ID of an entry.
    - `marker`: a whole number. Of its cell, from its grid. 0 for one that nobody has changed yet.
  - `planned`: text of up to 40 characters or null. A day, such as 2026-12-16, or a moment with its offset, such as 2026-12-16T09:00:00+01:00. Null for none.
- **Gives:** [Outcome](#outcome) (200)

#### `POST /several/sent`

Records that the same cell of several entries went out, each with its own copy, and says which were not recorded and why.

- **For:** Those who may see entries of that type, with the permission "send".
- **Takes:** an object
  - `language`: text of up to 40 characters. The code of the language of the cells.
  - `channel`: text of up to 100 characters. The ID of a channel.
  - `cells`: a list of objects. Up to 100 cells, one of each entry.
    - `entry`: text. The ID of an entry.
    - `marker`: a whole number. Of its cell, from its grid. 0 for one that nobody has changed yet.
  - `at`: text of up to 40 characters, optional. When it went out, as a moment with its offset, such as 2026-12-16T09:00:00+01:00. Now if left out.
  - `note`: text of up to 2,000 characters, optional.
  - `anyway`: true or false, optional, usually `false`. Records them even when required fields are empty, which each remembers.
- **Gives:** [SentOutcome](#sentoutcome) (200)

#### `POST /several/unsend`

Takes back several sends that were a mistake, each as for one, and says which stayed and why. Each plan that a send cleared comes back, unless something was planned since.

- **For:** Those who may see entries of that type, with the permission "send".
- **Takes:** an object
  - `sends`: a list of text. Up to 100 sends.
- **Gives:** [Outcome](#outcome) (200)

### At /files

#### `POST /files`

Uploads a file, if you may change entries of any type. Until one uses it, only you can open it, and it is deleted after 30 days.

- **For:** Those who may change entries of that type.
- **After the question mark:**
  - `name`: text of up to 1,000 characters. What to call it, such as "photo.jpg".
- **Takes:** the file itself
- **Gives:** [File](#file) (201)

#### `GET /files/{id}`

What is known about a file, and where it is used.

- **For:** Anyone who is signed in, about what they can see.
- **Gives:** [FileDetails](#filedetails) (200)

#### `PATCH /files/{id}`

Changes what a file is called, or the words that describe it.

- **For:** Those who may change entries of that type.
- **Takes:** an object
  - `name`: text of up to 200 characters, optional.
  - `description`: text of up to 2,000 characters, optional.
  - `translations`: an object with an object under each name, optional. By the code of a language, such as fr. Languages that are left out stay as they were.
- **Gives:** [FileDetails](#filedetails) (200)

#### `POST /files/{id}/delete-for-good`

Deletes a file everywhere it is used.

- **For:** Those who may change entries of that type, with the permission "purge".
- **Gives:** nothing (204)

#### `GET /files/{id}/content`

The file itself. Parts of it can be asked for with "Range".

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `download`: text, optional. Anything here saves it instead of showing it.
- **Gives:** the file (200)

### At /home

#### `GET /home`

What you have on your home screen.

- **For:** Anyone who is signed in, about what they can see.
- **Gives:** [Home](#home) (200)

#### `PUT /home`

Arranges your home screen.

- **For:** Anyone who is signed in, about what they can see.
- **Takes:** an object
  - `widgets`: a list of an object.
    - Either:
      - `id`: text of up to 100 characters.
      - `wide`: true or false, optional.
      - `kind`: `"list"`.
      - `type`: text of up to 100 characters.
      - `view`: text of up to 100 characters, optional.
    - Or:
      - `id`: text of up to 100 characters.
      - `wide`: true or false, optional.
      - `kind`: `"board"`.
      - `type`: text of up to 100 characters.
      - `view`: text of up to 100 characters.
    - Or:
      - `id`: text of up to 100 characters.
      - `wide`: true or false, optional.
      - `kind`: `"recent"`.
    - Or:
      - `id`: text of up to 100 characters.
      - `wide`: true or false, optional.
      - `kind`: `"calendar"`.
    - Or:
      - `id`: text of up to 100 characters.
      - `wide`: true or false, optional.
      - `kind`: `"to_send"`.
- **Gives:** [Home](#home) (200)

#### `DELETE /home`

Goes back to what everyone starts with.

- **For:** Anyone who is signed in, about what they can see.
- **Gives:** nothing (204)

### At /recent

#### `GET /recent`

The entries that changed last, each once.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `limit`: a whole number from 1 to 50, optional, usually `8`. The most to give.
- **Gives:** an object (200)
  - `items`: a list of [RecentChange](#recentchange).
  - `next`: text or null. Ask again with this as "after" for the rest. Null at the end.

### At /brand

#### `GET /brand`

The settings of the whole place.

- **For:** Those with the permission "settings".
- **Gives:** [Settings](#settings) (200)

#### `PATCH /brand`

Changes them. Anything left out stays as it is.

- **For:** Those with the permission "settings".
- **Takes:** an object
  - `marker`: a whole number. From your copy of it. Refused if someone changed it since.
  - `name`: text of up to 100 characters, optional.
  - `timeZone`: text, optional.
  - `color`: text or null, optional. Null for the default color.
  - `versions`: a whole number from 10 to 200, optional. How many to keep of each entry.
- **Gives:** [Settings](#settings) (200)

#### `PUT /brand/logo`

Replaces the logo.

- **For:** Those with the permission "settings".
- **Takes:** a picture of up to 1 MB
- **Gives:** [Look](#look) (200)

#### `DELETE /brand/logo`

Goes back to the default logo.

- **For:** Those with the permission "settings".
- **Gives:** nothing (204)

### At /languages

#### `GET /languages`

The languages entries can be written in.

- **For:** Anyone who is signed in, about what they can see.
- **Gives:** [Languages](#languages) (200)

#### `PUT /languages`

Sets the languages in order.

- **For:** Those with the permission "types".
- **Takes:** an object
  - `languages`: a list of text of up to 40 characters. Their codes, such as "fr" or "pt-BR", in order. One that is left out keeps its text, hidden.
  - `language`: text of up to 40 characters. The default: shown first, and new types start in it.
- **Gives:** [Languages](#languages) (200)

### At /activity

#### `GET /activity`

Who did what, the newest first. Only about what you can see.

- **For:** Anyone who is signed in, about what they can see.
- **After the question mark:**
  - `after`: text of up to 100 characters, optional. The "next" of the page before.
  - `limit`: a whole number from 1 to 100, optional, usually `50`. The most to give at once.
  - `about`: one of `"entries"`, `"types"`, `"people"`, `"settings"`, optional.
  - `by`: text of up to 100 characters, optional. The ID of a person.
- **Gives:** an object (200)
  - `items`: a list of [ActivityItem](#activityitem).
  - `next`: text or null. Ask again with this as "after" for the rest. Null at the end.

## Shapes

### Access

- `role`: one of `"owner"`, `"admin"`, `"editor"`, `"viewer"`.
- `usual`: one of `"none"`, `"view"`, `"edit"`. For every type that isn't private.
- `permissions`: a list of one of `"types"`, `"purge"`, `"people"`, `"settings"`, `"send"`.
- `types`: an object with one of `"none"`, `"view"`, `"edit"` under each name. Types where it isn't the usual one, by ID.

### ActivityItem

- `id`: text.
- `at`: text. A moment, such as 2026-12-15T19:30:12.000Z.
- `action`: one of `"entry_added"`, `"entry_changed"`, `"entry_restored"`, `"version_restored"`, `"log_added"`, `"log_corrected"`, `"entry_trashed"`, `"log_removed"`, `"log_restored"`, `"log_deleted"`, `"entry_deleted"`, `"release_changed"`, `"sent"`, `"send_changed"`, `"send_removed"`, `"type_added"`, `"type_changed"`, `"field_converted"`, `"field_deleted"`, `"type_removed"`, `"setup"`, `"signed_in"`, `"invited"`, `"invitation_canceled"`, `"joined"`, `"access_changed"`, `"person_removed"`, `"password_link_made"`, `"password_link_canceled"`, `"password_changed"`, `"account_changed"`, `"settings_changed"`.
- `by`: [Person](#person) or null.
- `entry`: [Linked](#linked), optional.
- `type`: text, optional.
- `person`: [Person](#person), optional.
- `email`: text, optional.
- `changed`: a list of text, optional.

### Board

- `field`: text. The single choice field whose options are the lanes.
- `lanes`: a list of objects. The entries without one first, then one for each option in its order.
  - `value`: text or null. The ID of an option, or null for the entries without one.
  - `entries`: a whole number. How many it holds altogether that fit the shape and the words.
  - `items`: a list of [ListedEntry](#listedentry).
  - `next`: text or null. Ask again with this lane and this as "after" for more. Null at the end.
- `linked`: a list of [Linked](#linked). What the conditions link to.

### Calendar

- `items`: a list of [CalendarItem](#calendaritem). In order of when they start.
- `until`: text, optional. When there was too much: the last day that is complete.

### CalendarItem

- Either:
  - `kind`: `"date"`.
  - `entry`: text.
  - `type`: text.
  - `title`: text. The entry's name, in the language its type was written in first.
  - `field`: text. Where the date is.
  - `start`: text. A day, or a moment when it has a time, which is then in its own zone.
  - `end`: text, optional. A moment, or only a day such as 2026-12-15.
  - `zone`: text, optional. The time zone of a moment.
  - `place`: text, optional.
  - `yearly`: `true`, optional. Every year on the same day.
- Or:
  - `kind`: `"planned"`.
  - `entry`: text.
  - `type`: text.
  - `title`: text. The entry's name, in the language its type was written in first.
  - `channel`: text.
  - `language`: text. The code of a language.
  - `day`: text. The day, in the place's time zone.
  - `at`: text, optional. When it has a time.
  - `due`: `true`, optional. Its time has come, and it is not on hold.
  - `hold`: `true`, optional. On hold.
- Or:
  - `kind`: `"sent"`.
  - `entry`: text.
  - `type`: text.
  - `title`: text. The entry's name, in the language its type was written in first.
  - `channel`: text.
  - `language`: text. The code of a language.
  - `at`: text. When it went out.
  - `send`: text.

### Change

- `id`: text.
- `name`: text.
- `kind`: [Kind](#kind).
- `unit`: text, optional.
- `extra`: `true`, optional.
- `how`: one of `"added"`, `"removed"`, `"changed"`, `"renamed"`.
- `was`: anything, optional. Depends on the kind of field.
- `now`: anything, optional. Depends on the kind of field.

### Channel

- `id`: text.
- `name`: text.
- `languages`: a list of text. The codes of the languages it takes. Empty for all of them.
- `formatted`: true or false. Whether it takes formatted text, or only plain text.
- `removed`: true or false. Hidden, with everything kept.
- `marker`: a whole number. Goes up with each change. Send it back when changing this.

### Conversion

- `fits`: a whole number.
- `loses`: a whole number.
- `fails`: a whole number.
- `examples`: a list of objects.
  - `entry`: text.
  - `value`: text.
  - `loses`: true or false.

### CopiedField

- `id`: text.
- `key`: text.
- `name`: text. As it was called then, in that language.
- `kind`: [Kind](#kind).
- `unit`: text, optional.
- `many`: true or false, optional.
- `options`: a list of objects, optional. Those it used, as they were called.
  - `id`: text.
  - `name`: text.
  - `hidden`: true or false.
- `value`: anything. As it was stored: the IDs of options, entries and files.

### Copy

- `fields`: a list of [CopiedField](#copiedfield). The shared fields that had something.
- `text`: text, optional. The channel's own text, when it had one.
- `linked`: a list of objects. What the entries it linked to said. One whose type shares nothing has only its ID.
  - `id`: text.
  - `type`: text, optional. Left out for those who can't see its type.
  - `title`: text, optional.
  - `fields`: a list of [CopiedField](#copiedfield).
- `files`: a list of objects. As they were described then.
  - `id`: text.
  - `name`: text.
  - `type`: text.
  - `size`: a whole number.
  - `width`: a whole number, optional.
  - `height`: a whole number, optional.
  - `description`: text.

### Entry

- `id`: text.
- `type`: text. The ID of its type.
- `key`: text. Its short name.
- `title`: text.
- `values`: an object with anything under each name. Values by the key of their field. Empty ones are left out, and so are links to what you can't see. In a text, such a link is only its words.
- `linked`: a list of [Linked](#linked). Everything its links point at.
- `files`: a list of [File](#file). Every file in it.
- `marker`: text. Send it back when changing this entry.
- `added`: [Trace](#trace).
- `changed`: [Trace](#trace).
- `trashed`: text, optional. When it was put in the trash.
- `extra`: a list of [ExtraField](#extrafield). Fields that only this one has.
- `last`: an object with [Last](#last) under each name. When each running field last got a value.
- `lastNote`: [Last](#last), optional.
- `language`: text, optional. The code of the language it is shown in. Only for types with languages.
- `translated`: a list of text, optional. The other languages it has text of its own in, by code. Only for types with languages.
- `written`: an object with a whole number under each name, optional. For each language after the first, by code: how many of the fields that differ by language are written in it. Only for one entry of a type with languages.
- `titleIn`: text, optional. The language its title is in, when it has none yet in the one it is shown in.

### EntryList

- `items`: a list of [ListedEntry](#listedentry).
- `next`: text or null.
- `groups`: a list of objects.
  - `value`: text or a number or true or false or null.
  - `entries`: a whole number.
- `total`: a whole number, optional. Only with the first page.
- `linked`: a list of [Linked](#linked). What the conditions link to.

### ErrorCode

It is one of `"invalid_json"`, `"invalid_value"`, `"required"`, `"too_short"`, `"too_many_options"`, `"file_empty"`, `"file_unsafe"`, `"file_disguised"`, `"zip_damaged"`, `"zip_unsafe"`, `"zip_unreadable"`, `"unknown_name"`, `"wrong_code"`, `"wrong_password"`, `"before_start"`, `"not_signed_in"`, `"wrong_sign_in"`, `"not_allowed"`, `"not_same_site"`, `"unseen"`, `"more_than_you_have"`, `"not_found"`, `"already_set_up"`, `"already_exists"`, `"already_member"`, `"already_invited"`, `"changed"`, `"not_empty"`, `"not_hidden"`, `"file_in_use"`, `"is_running"`, `"in_trash"`, `"not_in_trash"`, `"link_ended"`, `"too_large"`, `"too_many_tries"`, `"unexpected"`, `"not_ready"`.

### ExtraField

- `id`: text.
- `name`: text.
- `kind`: [Kind](#kind).
- `unit`: text, optional.
- `running`: true or false, optional.
- `value`: anything, optional. Depends on the kind of field.
- `last`: [Last](#last), optional.
- `translations`: [Translations](#translations), optional.

### ExtraFieldInput

- `id`: a UUID, optional. Of the one to change, or made up by you for a new one.
- `name`: text of up to 100 characters, optional.
- `kind`: [Kind](#kind), optional.
- `unit`: text of up to 20 characters, optional.
- `running`: true or false, optional.
- `value`: anything, optional.
- `remove`: true or false, optional. Takes the field away.

### ExtraPart

- `ref`: text. What to call it in a shape.
- `name`: text.
- `kind`: [Kind](#kind).
- `unit`: text, optional.
- `running`: true or false, optional.
- `entries`: a whole number.

### Field

- `id`: text.
- `key`: text. Its name in files and here.
- `name`: text.
- `kind`: [Kind](#kind).
- `title`: true or false. The one field that names an entry.
- `help`: text.
- `required`: true or false.
- `steps`: true or false, optional. Show a single choice as steps on each entry.
- `inList`: true or false. A starting column in lists.
- `hidden`: true or false. Removed from entries, with its values kept.
- `running`: true or false, optional. Each new value is added with its date.
- `perLanguage`: true or false. Whether each language has its own value.
- `shared`: true or false. Whether it goes out with what is sent.
- `default`: anything, optional. What a new entry starts with.
- `options`: a list of objects, optional.
  - `id`: text.
  - `name`: text.
  - `hidden`: true or false.
- `unit`: text, optional.
- `to`: a list of text, optional. The types a link can point to. Empty means any.
- `many`: true or false, optional.

### FieldInput

- `id`: text, optional. Of a field that is there already.
- `key`: text, optional. Its name in files and here. Made from its name if left out.
- `name`: text of up to 100 characters.
- `kind`: [Kind](#kind).
- `title`: true or false, optional, usually `false`. The one field that names an entry. Always short text.
- `help`: text of up to 300 characters, optional.
- `required`: true or false, optional, usually `false`.
- `steps`: true or false, optional. Show a single choice as steps on each entry.
- `inList`: true or false, optional, usually `false`. A starting column in lists.
- `hidden`: true or false, optional. Takes it off entries, with its values kept. Left out, a new field shows, and one that is there already stays as it was.
- `running`: true or false, optional, usually `false`. Each new value is added with its date.
- `perLanguage`: true or false, optional. Whether each language has its own value. Long text does unless you say otherwise. Always for the title, and never for a field that keeps every value.
- `shared`: true or false, optional. Whether it goes out with what is sent. A new field of a type that sends does, apart from email and phone.
- `default`: anything, optional. What a new entry starts with. "now" for the day or moment it is added.
- `options`: a list of objects, optional.
  - `id`: text, optional.
  - `name`: text of up to 100 characters.
  - `hidden`: true or false, optional, usually `false`.
- `unit`: text of up to 20 characters, optional.
- `to`: a list of text, optional. The types a link can point to, by ID. Empty for any.
- `many`: true or false, optional. Whether a link or a file field can hold several.

### File

- `id`: text.
- `name`: text.
- `type`: text. What its content is, such as "image/jpeg".
- `size`: a whole number. In bytes.
- `width`: a whole number, optional.
- `height`: a whole number, optional.
- `description`: text.
- `translations`: [Translations](#translations).
- `added`: [Trace](#trace).

### FileCell

- `going`: true or false.
- `planned`: text or null.
- `hold`: true or false.
- `text`: text or null. The words for this channel, when they differ.

### FileChange

- Either:
  - `about`: `"value"`.
  - `field`: text. The key of the field.
  - `everyLanguage`: true or false, optional. It doesn't vary by language, so it changes every language.
  - `running`: true or false, optional. It keeps every value, so the new one is added to the log, for today.
  - `part`: text. Stands for this change when choosing which side of a clash to keep.
  - `line`: a whole number, optional. The line of the file it is on.
  - `was`: anything, optional. What it is here now. Missing for something the file adds.
  - `becomes`: anything, optional. What the file makes it. Missing for something the file takes away.
  - `clash`: true or false, optional. Changed here too since the file was given out. Nothing is saved until someone chooses.
  - `language`: text, optional. In a file with every language, the code of the language it changes, when it doesn't change every one.
  - `file`: text, optional. In an import, for an entry with more than one file: the path of the file it is in, which choices go by.
- Or:
  - `about`: `"extra"`.
  - `name`: text.
  - `part`: text. Stands for this change when choosing which side of a clash to keep.
  - `line`: a whole number, optional. The line of the file it is on.
  - `was`: an object, optional. What it is here now. Missing for something the file adds.
    - `name`: text.
    - `kind`: [Kind](#kind).
    - `unit`: text, optional.
    - `running`: true or false, optional.
    - `value`: anything, optional. Depends on the kind of field.
    - `translations`: [Translations](#translations), optional.
  - `becomes`: an object, optional. What the file makes it. Missing for something the file takes away.
    - `name`: text.
    - `kind`: [Kind](#kind).
    - `unit`: text, optional.
    - `running`: true or false, optional.
    - `value`: anything, optional. Depends on the kind of field.
    - `translations`: [Translations](#translations), optional.
  - `clash`: true or false, optional. Changed here too since the file was given out. Nothing is saved until someone chooses.
  - `language`: text, optional. In a file with every language, the code of the language it changes, when it doesn't change every one.
  - `file`: text, optional. In an import, for an entry with more than one file: the path of the file it is in, which choices go by.
- Or:
  - `about`: `"log"`.
  - `part`: text. Stands for this change when choosing which side of a clash to keep.
  - `line`: a whole number, optional. The line of the file it is on.
  - `was`: [FileItem](#fileitem), optional. What it is here now. Missing for something the file adds.
  - `becomes`: [FileItem](#fileitem), optional. What the file makes it. Missing for something the file takes away.
  - `clash`: true or false, optional. Changed here too since the file was given out. Nothing is saved until someone chooses.
  - `language`: text, optional. In a file with every language, the code of the language it changes, when it doesn't change every one.
  - `file`: text, optional. In an import, for an entry with more than one file: the path of the file it is in, which choices go by.
- Or:
  - `about`: `"release"`.
  - `channel`: text.
  - `part`: text. Stands for this change when choosing which side of a clash to keep.
  - `line`: a whole number, optional. The line of the file it is on.
  - `was`: [FileCell](#filecell), optional. What it is here now. Missing for something the file adds.
  - `becomes`: [FileCell](#filecell), optional. What the file makes it. Missing for something the file takes away.
  - `clash`: true or false, optional. Changed here too since the file was given out. Nothing is saved until someone chooses.
  - `language`: text, optional. In a file with every language, the code of the language it changes, when it doesn't change every one.
  - `file`: text, optional. In an import, for an entry with more than one file: the path of the file it is in, which choices go by.
- Or:
  - `about`: `"sent"`.
  - `channel`: text.
  - `part`: text. Stands for this change when choosing which side of a clash to keep.
  - `line`: a whole number, optional. The line of the file it is on.
  - `was`: an object, optional. What it is here now. Missing for something the file adds.
    - `at`: text. A moment, such as 2026-12-15T19:30:12.000Z.
    - `link`: text or null.
    - `note`: text.
  - `becomes`: an object, optional. What the file makes it. Missing for something the file takes away.
    - `at`: text. A moment, such as 2026-12-15T19:30:12.000Z.
    - `link`: text or null.
    - `note`: text.
  - `clash`: true or false, optional. Changed here too since the file was given out. Nothing is saved until someone chooses.
  - `language`: text, optional. In a file with every language, the code of the language it changes, when it doesn't change every one.
  - `file`: text, optional. In an import, for an entry with more than one file: the path of the file it is in, which choices go by.

### FileDetails

- `id`: text.
- `name`: text.
- `type`: text. What its content is, such as "image/jpeg".
- `size`: a whole number. In bytes.
- `width`: a whole number, optional.
- `height`: a whole number, optional.
- `description`: text.
- `translations`: [Translations](#translations).
- `added`: [Trace](#trace).
- `uses`: a list of objects. Up to 50 of the entries that use it.
  - `id`: text.
  - `type`: text. The ID of its type.
  - `title`: text.
  - `trashed`: true or false.
  - `fields`: a list of text.
  - `inNotes`: true or false.
  - `isPast`: true or false. Only an earlier version still has the file.
- `entries`: a whole number. How many of the entries you can see use it. Others aren't counted.
- `canChange`: true or false.
- `canDelete`: true or false.

### FileItem

- `at`: text. A moment, or only a day such as 2026-12-15.
- `field`: text, optional. The key of its field, or the ID of a field of its own.
- `value`: anything, optional. Depends on the kind of field.
- `text`: text.
- `links`: a list of text. What its note links to.

### FilePreview

- `marker`: text. Send it back to save it. Refused if the entry changed in between.
- `language`: text, optional. The code of the language the file is in. Only for types with languages, unless it holds every language.
- `otherLayout`: one of `"each_language"`, `"first_language_first"`, optional. How the file holds its languages, when the type writes its files the other way. It is read all the same.
- `known`: true or false. Whether it was compared with the copy that was given out, so that changes made here since stay.
- `downloaded`: text, optional. When that copy was given out.
- `mistakes`: a list of [Problem](#problem). Each keeps the whole file out.
- `changes`: a list of [FileChange](#filechange).
- `unknown`: a list of [FileUnknown](#fileunknown). Names the type doesn't know. Say for each whether to keep it on this entry.
- `notices`: a list of text. What is worth saying once, such as a time that was written with an offset.
- `linked`: a list of [Linked](#linked). Everything the changes link to.
- `files`: a list of [File](#file). Every file in the changes.

### FileSaved

- `entry`: [Entry](#entry).
- `count`: a whole number. How many changes were saved.
- `undo`: text, optional. Takes it all back for 10 minutes, if nothing changed since. Missing when nothing changed.

### FileUnknown

- `name`: text.
- `line`: a whole number.
- `kind`: [Kind](#kind). Guessed from the value.
- `value`: anything. Depends on the kind of field.
- `file`: text, optional. In an import, for an entry with more than one file: the path of the first file that has it.

### Found

- `id`: text.
- `type`: text. The ID of its type.
- `title`: text.
- `trashed`: true or false.
- `found`: an object, optional. Where the words are, unless its title has them all.
  - `field`: text, optional.
  - `text`: text.
  - `language`: text, optional. The code of the language, when the words are only in another one.
- `card`: an object, optional. List values without formatted text. With compact=true, only summary fields and the first picture, with long text cut after 200 characters. Omitted for titles alone.
  - `values`: an object with anything under each name. Values by the key of their field. Empty ones are left out, and so are links to what you can't see. In a text, such a link is only its words.
  - `linked`: a list of [Linked](#linked). Everything its links point at.
  - `files`: a list of [File](#file). The files in its fields.
  - `extra`: a list of [ExtraField](#extrafield). Fields that only this one has.

### Grid

- `channels`: a list of text. The channels this entry shows, in order.
- `releases`: a list of [Release](#release). The cells that someone changed. Any other is going, with nothing planned.

### History

- `title`: text.
- `type`: text.
- `items`: a list of [VersionItem](#versionitem).
- `next`: null.
- `most`: a whole number. How many are kept.
- `isCut`: true or false. Whether there were more once.
- `linked`: a list of [Linked](#linked).

### Home

- `widgets`: a list of [Widget](#widget) or null. Null until you arrange your own.

### ImportCard

- `path`: text. The path of its file in the zip, which stands for it in choices.
- `is`: one of `"added"`, `"changed"`, `"same"`, `"missing"`, `"unreadable"`.
- `type`: text. The key in the zip of the type it is in.
- `entry`: text, optional. The entry here, for one that is changed, the same or missing. One you can't see any more is a card that can't be read, since it changed.
- `title`: text. For one that is here, its name as it is now.
- `values`: an object with anything under each name, optional. Its values that lists show, for one that is added.
- `card`: an object, optional. For one that is here, its card as it is now, with only summary fields and the first picture.
  - `values`: an object with anything under each name. Values by the key of their field. Empty ones are left out, and so are links to what you can't see. In a text, such a link is only its words.
  - `linked`: a list of [Linked](#linked). Everything its links point at.
  - `files`: a list of [File](#file). The files in its fields.
  - `extra`: a list of [ExtraField](#extrafield). Fields that only this one has.
- `changes`: a list of [FileChange](#filechange), optional. What it changes. Those with clash wait for a choice.
- `linked`: a list of [Linked](#linked), optional. Every entry that its changes and values link to, as far as you may see them. For one that comes in with it, the type can be its key in the zip.
- `unknown`: a list of [FileUnknown](#fileunknown), optional. Names its files have that its type doesn't.
- `mistakes`: a list of [Problem](#problem), optional. Why it can't be read. It stays out, and the rest come in.
- `notices`: a list of text, optional.
- `also`: a list of text, optional. For a type with a file for each language, the other files of it.

### ImportCards

- `cards`: a list of [ImportCard](#importcard).
- `next`: text or null. Gives the cards after these, as "after".

### ImportDone

- `added`: a whole number.
- `changed`: a whole number.
- `trashed`: a whole number.
- `types`: a whole number. The types it made.
- `notices`: a list of text.
- `undo`: text, optional. Takes it all back for 10 minutes, if nothing changed since.

### ImportPreview

- `id`: text. What to ask for it by, for an hour, only for whoever sent it.
- `marker`: text. Send it back to bring it in. Refused if anything changed in between.
- `place`: an object.
  - `timeZone`: text, optional. The time zone it takes, for a place with nothing in it yet.
  - `languages`: a list of text. The languages it adds.
  - `lacking`: a list of text. The languages of the files that the place lacks and that may be added or left out, whether or not they are being added.
  - `channels`: a list of text. The channels it adds.
  - `refused`: a list of [Problem](#problem), optional. What of these you may not do.
- `types`: a list of [ImportType](#importtype).
- `counts`: an object.
  - `added`: a whole number.
  - `changed`: a whole number.
  - `clashes`: a whole number.
  - `same`: a whole number.
  - `missing`: a whole number.
  - `unreadable`: a whole number.
- `cards`: a list of [ImportCard](#importcard).
- `next`: text or null. Gives the cards after these, as "after".
- `files`: a whole number. How many files that entries use come with it.
- `brings`: a list of text. The path of each of those files that is not here yet.
- `stays`: a list of text. What is neither an entry nor the place’s, which stays where it is.
- `notices`: a list of text.

### ImportSuggested

- `fields`: a list of objects.
  - `key`: text. What choices name it by.
  - `name`: text.
  - `kind`: [Kind](#kind).
  - `from`: an object. Where each value comes from: a name at the top, the first heading, the file name, the day the name starts with, the folder, or the text.
    - Either:
      - `top`: text.
    - Or:
      - `heading`: `true`.
    - Or:
      - `file`: `true`.
    - Or:
      - `day`: `true`.
    - Or:
      - `folder`: `true`.
    - Or:
      - `text`: `true`.
  - `perLanguage`: true or false.
  - `options`: a list of text, optional.
  - `files`: a whole number. How many files have it.
  - `title`: `true`, optional. It names each entry, so it is always text and stays.
  - `left`: `true`, optional. It was left out, and can be brought back.
- `folders`: a list of text. The folders inside it, each of which can be left out.
- `title`: one of `"top"`, `"heading"`, `"file"`. Where the name of each entry comes from first.
- `languages`: an object, optional. The languages of its files, the first first, and whether a folder or the end of a name says each.
  - `by`: one of `"folder"`, `"name"`.
  - `codes`: a list of text.
- `stays`: a list of text. Names at the top that hold names of their own, which stay in the files as they are.
- `private`: true or false. Whether it looks like it holds personal details, so it is private at first.

### ImportType

- `key`: text. Its key in the zip, which stands for it in choices.
- `name`: text.
- `plural`: text.
- `id`: text, optional. The type here. Missing for one that would be made.
- `icon`: text, optional. How one that would be made looks.
- `color`: text, optional.
- `fields`: a list of objects, optional. The fields of one that would be made, as far as its cards need them.
  - `key`: text. Its name in files and here.
  - `name`: text.
  - `kind`: [Kind](#kind).
  - `title`: true or false. The one field that names an entry.
  - `inList`: true or false. A starting column in lists.
  - `options`: a list of objects, optional.
    - `id`: text.
    - `name`: text.
    - `hidden`: true or false.
  - `unit`: text, optional.
- `dates`: a list of objects, optional. Which of those are on the calendar, by their keys.
  - `field`: text.
  - `end`: text, optional.
  - `place`: text, optional.
  - `yearly`: true or false.
- `language`: text, optional. The code of the language it would be written in first.
- `refused`: a list of [Problem](#problem), optional. Why its entries can't come in.
- `unknown`: a list of objects. Names its entries have that it doesn't, with how many have each.
  - `name`: text.
  - `kind`: [Kind](#kind).
  - `count`: a whole number.
- `canAdd`: true or false. Whether those names can be added to it as fields.
- `suggested`: [ImportSuggested](#importsuggested), optional. For a type suggested from a folder brought as it is: where each field comes from.
- `past`: a list of objects, optional. For a folder brought into a type that sends, to someone who may send: its channels, to say where its new entries were sent before.
  - `id`: text.
  - `name`: text.

### Invitation

- `id`: text.
- `email`: text.
- `access`: [Access](#access).
- `expires`: text. A moment, such as 2026-12-15T19:30:12.000Z.
- `madeBy`: [Person](#person).
- `canChange`: true or false.

### Kind

It is one of `"text"`, `"long_text"`, `"rich_text"`, `"number"`, `"toggle"`, `"date"`, `"date_time"`, `"choice"`, `"choices"`, `"tags"`, `"link"`, `"file"`, `"url"`, `"email"`, `"phone"`.

### Languages

- `languages`: a list of text. Their codes, such as "en" or "pt-BR", in order.
- `language`: text. The default: shown first, and new types start in it.

### Last

- `at`: text. A moment, or only a day such as 2026-12-15.
- `by`: [Person](#person).
- `writer`: text, optional. Who wrote it, as a file brought in from elsewhere names them.
- `count`: a whole number. How many there are altogether.

### LinkBack

- `id`: text.
- `type`: text. The ID of its type.
- `title`: text.
- `trashed`: true or false.
- `fields`: a list of text. The names of the fields that link.

### LinkPurpose

- Either:
  - `kind`: `"invitation"`.
  - `place`: text.
  - `email`: text.
  - `madeBy`: text.
  - `hasAccount`: true or false.
- Or:
  - `kind`: `"password"`.
  - `place`: text.
  - `name`: text.
  - `email`: text.

### Linked

- `id`: text.
- `type`: text. The ID of its type.
- `title`: text.
- `trashed`: true or false.

### ListedEntry

- `id`: text.
- `type`: text. The ID of its type.
- `key`: text. Its short name.
- `title`: text.
- `values`: an object with anything under each name. Values by the key of their field. Empty ones are left out, and so are links to what you can't see. In a text, such a link is only its words.
- `linked`: a list of [Linked](#linked). Everything its links point at.
- `files`: a list of [File](#file). Every file in it.
- `marker`: text. Send it back when changing this entry.
- `added`: [Trace](#trace).
- `changed`: [Trace](#trace).
- `trashed`: text, optional. When it was put in the trash.
- `extra`: a list of [ExtraField](#extrafield). Fields that only this one has.
- `last`: an object with [Last](#last) under each name. When each running field last got a value.
- `lastNote`: [Last](#last), optional.
- `language`: text, optional. The code of the language it is shown in. Only for types with languages.
- `translated`: a list of text, optional. The other languages it has text of its own in, by code. Only for types with languages.
- `written`: an object with a whole number under each name, optional. For each language after the first, by code: how many of the fields that differ by language are written in it. Only for one entry of a type with languages.
- `titleIn`: text, optional. The language its title is in, when it has none yet in the one it is shown in.
- `group`: text or a number or true or false or null, optional.
- `grid`: [Grid](#grid), optional. Where it goes. Only for types with Sending.

### Log

- `items`: a list of [LogItem](#logitem).
- `next`: text or null.
- `linked`: a list of [Linked](#linked).
- `files`: a list of [File](#file).

### LogItem

- `id`: text.
- `field`: text, optional. Missing for a note.
- `at`: text. A moment, or only a day such as 2026-12-15.
- `value`: anything, optional. Depends on the kind of field.
- `text`: text. A note as Markdown, or a remark beside a value. A link to what you can't see is only its words.
- `translations`: [Translations](#translations), optional.
- `links`: a list of text. What a note links to, without what you can't see.
- `added`: [Trace](#trace).
- `writer`: text, optional. Who wrote it, as a file brought in from elsewhere names them.
- `earlier`: a list of objects.
  - `at`: text. A moment, or only a day such as 2026-12-15.
  - `value`: anything, optional. Depends on the kind of field.
  - `text`: text. A note as Markdown, or a remark beside a value. A link to what you can't see is only its words.
  - `translations`: [Translations](#translations), optional.
  - `links`: a list of text. What a note links to, without what you can't see.
  - `corrected`: [Trace](#trace).
- `marker`: a whole number. Goes up with each change. Send it back when changing this.
- `removed`: [Trace](#trace), optional.
- `from`: [Linked](#linked), optional. The entry it was written in, for a note that links here.

### Look

- `color`: text or null. Such as #1f7c95.
- `logo`: text or null. Its address.

### MadeBoard

- `type`: [Type](#type).
- `view`: [View](#view).

### Member

- `id`: text.
- `name`: text.
- `email`: text.
- `access`: [Access](#access).
- `marker`: a whole number. Goes up with each change. Send it back when changing this.
- `passwordLink`: text, optional. When their link for a new password runs out.
- `canChange`: true or false.

### NewLink

- `id`: text, optional. Of the invitation, when it is for one.
- `link`: text. It can't be shown again.
- `expires`: text. A moment, such as 2026-12-15T19:30:12.000Z.

### Opening

- `others`: a list of [Person](#person).
- `marker`: text. Of the entry now.

### Outcome

- `done`: a list of text. The entries that changed, or already were as asked.
- `failed`: a list of objects. Those that stayed as they were, and why. Each is as it would have been for that entry alone.
  - `id`: text.
  - `problems`: a list of [Problem](#problem).

### Person

- `id`: text.
- `name`: text.

### Plan

- `day`: text. The day, in the place's time zone.
- `at`: text, optional. The moment, when it has a time.

### Post

- `version`: text. Give this as "copied" when recording what went out.
- `formatted`: true or false. Whether the channel takes formatted text.
- `parts`: a list of objects. The title first, then each text.
  - `markdown`: true or false. Formatted text, as Markdown.
  - `text`: text.

### Problem

- `code`: [ErrorCode](#errorcode).
- `message`: text. A plain sentence for people.
- `field`: text, optional. Where the problem is, such as "fields.2.name".
- `least`: a number, optional.
- `most`: a number, optional.
- `minutes`: a number, optional. How long to wait.
- `line`: a whole number, optional. The line of a file that it is about, counting from 1.

### Problems

- `errors`: a list of [Problem](#problem).

### RecentChange

- `id`: text.
- `title`: text.
- `type`: text.
- `action`: one of `"entry_added"`, `"entry_changed"`, `"entry_restored"`, `"version_restored"`, `"log_added"`, `"log_corrected"`.
- `at`: text. A moment, such as 2026-12-15T19:30:12.000Z.
- `by`: [Person](#person).

### Release

- `language`: text. The code of a language.
- `channel`: text.
- `going`: true or false. False once someone said it isn't going there.
- `planned`: [Plan](#plan) or null.
- `hold`: true or false. Stops it from our side, whatever its plan says.
- `text`: text or null. Text of its own for this channel. Without it, the channel takes the entry's.
- `marker`: a whole number. 0 for a cell that nobody has changed yet.
- `changed`: an object, optional.
  - `at`: text.
  - `by`: [Person](#person).
- `sent`: an object, optional. Once it was sent.
  - `times`: a whole number.
  - `last`: text. When the last one went out.
  - `changed`: true or false. Whether what would go out now differs from what the last one copied.

### Send

- `id`: text.
- `language`: text. The code of a language.
- `channel`: text.
- `at`: text. When it went out.
- `link`: text or null. Where it can be seen.
- `note`: text.
- `missing`: a list of objects. The required fields that were empty.
  - `id`: text.
  - `name`: text.
- `copy`: [Copy](#copy).
- `kept`: a list of text. The files of the copy that are still kept. Any other was removed for good.
- `marker`: a whole number. Goes up with each change. Send it back when changing this.
- `added`: [Trace](#trace).
- `changed`: [Trace](#trace).
- `writer`: text, optional. Who sent it, as a file brought in from elsewhere names them.

### SentOutcome

- `done`: a list of text. The entries that were marked sent.
- `failed`: a list of objects. Those that stayed as they were, and why. Each is as it would have been for that entry alone.
  - `id`: text.
  - `problems`: a list of [Problem](#problem).
- `sends`: a list of objects. What was recorded for each entry that was marked sent.
  - `id`: text. The send, to take it back.
  - `entry`: text.
  - `missing`: a list of objects. The required fields that were empty.
    - `id`: text.
    - `name`: text.

### Session

- Either:
  - `state`: `"setup"`.
- Or:
  - `state`: `"signed_out"`.
  - `place`: text.
  - `look`: [Look](#look).
  - `themes`: a list of [Theme](#theme).
- Or:
  - `state`: `"signed_in"`.
  - `place`: text.
  - `look`: [Look](#look).
  - `themes`: a list of [Theme](#theme).
  - `timeZone`: text.
  - `person`: an object.
    - `id`: text.
    - `name`: text.
    - `email`: text.
  - `access`: [Access](#access).
  - `mostUpload`: a whole number. The most that one file can have, in bytes.
  - `languages`: a list of text. Their codes, such as "en" or "pt-BR", in order.
  - `language`: text. The default: shown first, and new types start in it.

### Settings

- `color`: text or null. Such as #1f7c95.
- `logo`: text or null. Its address.
- `name`: text.
- `timeZone`: text.
- `versions`: a whole number.
- `marker`: a whole number. Goes up with each change. Send it back when changing this.

### Shape

- `match`: one of `"all"`, `"any"`.
- `conditions`: a list of objects.
  - `field`: text.
  - `is`: [Test](#test).
  - `value`: anything, optional.
- `sort`: a list of objects.
  - `field`: text.
  - `down`: true or false, optional.
- `group`: an object or null.
  - `field`: text.
  - `down`: true or false, optional.
- `columns`: a list of text or null.
- `display`: one of `"table"`, `"cards"`, `"board"`, optional. A table when left out.
- `lanes`: text, optional. The single choice field whose options are the lanes of a board.

### ShapeInput

- `match`: one of `"all"`, `"any"`, optional, usually `all`.
- `conditions`: a list of objects, optional.
  - `field`: text of up to 200 characters. What it looks at: a field by its ID or key, "extra:<kind>:<name>" for a field that only some entries have, "log:<field>" for when a running field last got a value, a fact such as "entry:added", "entry:written" for languages, or "channel:<channel ID>:<language code>" for a cell of the grid.
  - `is`: [Test](#test).
  - `value`: anything, optional. For a cell: what it says, such as ["due", "planned"], or a day it is planned on, or a number of days.
- `sort`: a list of objects, optional.
  - `field`: text of up to 200 characters. What it looks at: a field by its ID or key, "extra:<kind>:<name>" for a field that only some entries have, "log:<field>" for when a running field last got a value, a fact such as "entry:added", "entry:written" for languages, or "channel:<channel ID>:<language code>" for a cell of the grid.
  - `down`: true or false, optional.
- `group`: an object or null, optional.
  - `field`: text of up to 200 characters. What it looks at: a field by its ID or key, "extra:<kind>:<name>" for a field that only some entries have, "log:<field>" for when a running field last got a value, a fact such as "entry:added", "entry:written" for languages, or "channel:<channel ID>:<language code>" for a cell of the grid.
  - `down`: true or false, optional.
- `columns`: a list of text of up to 200 characters or null, optional. Null for those of the type.
- `display`: one of `"table"`, `"cards"`, `"board"`, optional. A table when left out.
- `lanes`: text of up to 200 characters, optional. The single choice field whose options are the lanes of a board, by its ID or key. A board without one takes the type's, or else the field that shows as steps, or else the first single choice.

### Story

- `items`: a list of [StoryItem](#storyitem).
- `next`: text or null. Ask again with this as "after" for the rest. Null at the end.
- `linked`: a list of [Linked](#linked).
- `files`: a list of [File](#file).

### StoryItem

- Either:
  - `kind`: one of `"note"`, `"reading"`.
  - `item`: [LogItem](#logitem).
- Or:
  - `kind`: `"edit"`.
  - `id`: text.
  - `at`: text. A moment, such as 2026-12-15T19:30:12.000Z.
  - `by`: [Person](#person).
  - `fields`: a list of text.
  - `added`: `true`, optional. When it was added, rather than changed.
- Or:
  - `kind`: `"stage"`.
  - `id`: text.
  - `at`: text. A moment, such as 2026-12-15T19:30:12.000Z.
  - `by`: [Person](#person).
  - `field`: text.
  - `was`: text or null.
  - `now`: text or null.
- Or:
  - `kind`: `"plan"`.
  - `id`: text.
  - `at`: text. A moment, or only a day such as 2026-12-15.
  - `by`: [Person](#person).
  - `channel`: text. The name of the channel.
  - `language`: text.
- Or:
  - `kind`: `"send"`.
  - `id`: text.
  - `at`: text. When it went out.
  - `by`: [Person](#person).
  - `channel`: text. The name of the channel.
  - `language`: text.
  - `recorded`: text. When "by" wrote it down, which can be long after it went out.
  - `writer`: text, optional. Who sent it, as a file brought in from elsewhere names them.

### Test

It is one of `"contains"`, `"is"`, `"starts_with"`, `"equals"`, `"above"`, `"below"`, `"between"`, `"on"`, `"before"`, `"after"`, `"next_days"`, `"last_days"`, `"not_last_days"`, `"any_of"`, `"none_of"`, `"yes"`, `"no"`, `"empty"`, `"not_empty"`.

### Theme

- `key`: text.
- `name`: text.
- `look`: one of `"light"`, `"dark"`, `"both"`.
- `stylesheet`: text.
- `sounds`: an object with text under each name.

### ToSend

- `items`: a list of objects. What is due first, then the rest by when it is planned.
  - `kind`: `"planned"`.
  - `entry`: text.
  - `type`: text.
  - `title`: text. The entry's name, in the language its type was written in first.
  - `channel`: text.
  - `language`: text. The code of a language.
  - `day`: text. The day, in the place's time zone.
  - `at`: text, optional. When it has a time.
  - `due`: `true`, optional. Its time has come, and it is not on hold.
  - `hold`: `true`, optional. On hold.
- `more`: a whole number. How many more there are.

### Trace

- `at`: text. A moment, such as 2026-12-15T19:30:12.000Z.
- `by`: [Person](#person).

### Translations

It is an object with an object with text under each name under each name.

### Type

- `id`: text.
- `key`: text.
- `name`: text.
- `plural`: text.
- `icon`: text.
- `color`: text.
- `private`: true or false.
- `fields`: a list of [Field](#field).
- `guidance`: text.
- `languages`: true or false. Whether its entries are written in several languages.
- `language`: text. The code of the language it is written in first.
- `sending`: true or false. Whether its entries are sent somewhere, with a grid of where each one goes.
- `channels`: a list of objects. Where its entries usually go, in order.
  - `id`: text.
  - `since`: text or null. Entries added before this don't have it, unless they were given it.
- `calendar`: true or false. Whether its dates are on the calendar.
- `dates`: a list of objects. Which of its dates are on the calendar. They are kept while the calendar is off.
  - `field`: text. A field with a date, or a date and time.
  - `end`: text, optional. Another field of the same kind, where it ends.
  - `place`: text, optional. A field of short text that says where it is.
  - `yearly`: true or false. Whether it comes back on the same day every year.
- `lanes`: text, optional. The single choice field whose options are the lanes of its boards, unless a board chose another. Without one, the field that shows as steps, or else the first.
- `languageFiles`: one of `"each_language"`, `"first_language_first"`, optional. How its entries are written as files in several languages, when it is every language in one file, the first language first. Without it, one file for each language.
- `marker`: a whole number. Goes up with each change. Send it back when changing this.
- `level`: one of `"none"`, `"view"`, `"edit"`. What you may do with its entries.
- `entries`: a whole number. Apart from those in the trash.
- `trashed`: a whole number, optional. How many are in the trash. Only for someone who may change types and edit entries of this one.

### Version

- `id`: text.
- `at`: text. A moment, such as 2026-12-15T19:30:12.000Z.
- `by`: [Person](#person).
- `kind`: one of `"added"`, `"changed"`, `"restored"`, `"aside"`, `"earliest"`.
- `since`: text. When this person started, and "at" is when they stopped.
- `from`: text, optional. When the version ended that this one brought back.
- `changes`: a list of [Change](#change).
- `values`: an object with anything under each name. Values by the key of their field. Empty ones are left out, and so are links to what you can't see. In a text, such a link is only its words.
- `extra`: a list of [ExtraField](#extrafield).
- `title`: text.
- `linked`: a list of [Linked](#linked).
- `files`: a list of [File](#file).
- `was`: an object, optional. What it said before.
  - `values`: an object with anything under each name. Values by the key of their field. Empty ones are left out, and so are links to what you can't see. In a text, such a link is only its words.
  - `extra`: a list of [ExtraField](#extrafield).
- `type`: text.
- `isNow`: true or false.
- `mayRestore`: true or false.
- `marker`: text.

### VersionItem

- `id`: text.
- `at`: text. A moment, such as 2026-12-15T19:30:12.000Z.
- `by`: [Person](#person).
- `kind`: one of `"added"`, `"changed"`, `"restored"`, `"aside"`, `"earliest"`.
- `since`: text. When this person started, and "at" is when they stopped.
- `from`: text, optional. When the version ended that this one brought back.
- `changes`: a list of [Change](#change).

### View

- `id`: text.
- `type`: text.
- `name`: text.
- `shared`: true or false.
- `shape`: [Shape](#shape).
- `marker`: a whole number. Goes up with each change. Send it back when changing this.
- `by`: [Person](#person).
- `canChange`: true or false.

### Widget

- Either:
  - `id`: text.
  - `wide`: true or false, optional.
  - `kind`: `"list"`.
  - `type`: text.
  - `view`: text, optional.
- Or:
  - `id`: text.
  - `wide`: true or false, optional.
  - `kind`: `"board"`.
  - `type`: text.
  - `view`: text.
- Or:
  - `id`: text.
  - `wide`: true or false, optional.
  - `kind`: `"recent"`.
- Or:
  - `id`: text.
  - `wide`: true or false, optional.
  - `kind`: `"calendar"`.
- Or:
  - `id`: text.
  - `wide`: true or false, optional.
  - `kind`: `"to_send"`.
