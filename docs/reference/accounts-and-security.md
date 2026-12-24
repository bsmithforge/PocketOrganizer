# Accounts and security

Signing in, permissions, tokens, secrets and defences.

## First run

A setup wizard asks for the site's name, then creates the first administrator. Setup is tied to the browser that began it, so a second visitor can't take over halfway through. In production it won't start until the public address is configured, because sign-in depends on it.

There is no setup code. Whoever opens a new install first can claim it.

## Signing in

There are **no passwords**. The options are:

- **Passkeys**, the default: a fingerprint, face or security key. Up to 10 per person, and the last one can't be removed. They only work on the domain where they were created, so moving to a new domain needs a planned handover.
- **Email links**, when email is set up. They work once, for 15 minutes.
- **GitHub, Google, Microsoft** and one social network account.
- **Company sign-in** through an access proxy, with groups mapped to roles.

Opening an email link doesn't sign you in. It shows a page with a **Continue** button. Email security scanners open every link they see, and would otherwise use it up.

If the only administrator loses their passkey and email isn't set up, the documented fix is editing the database by hand.

## Inviting people

Invitations work once and last 7 days. They go by email, or as a link to copy when email isn't set up. An administrator can also allow anyone from a given email domain to join with a set role.

Nothing shows that an invitation is waiting. People assume it failed and send another, and every copy works. A proposal, not built when we looked, would list waiting invitations with the role, sender and expiry, offer **Resend** and **Revoke**, and allow only one active link per address.

## Roles

Five fixed roles form a ladder: Subscriber, Contributor, Author, Editor and Administrator. Every action has a named permission, around 65 in total, and each names the lowest role that has it. Many come in pairs, one for your own work and one for anyone's. Code checks the permission, never the role.

Two lessons from their design notes:

- A feature can be allowed but unusable. Editors may change an entry's author, but the list of people comes from an administrators-only address, so the picker never appears.
- The agreed fix is a separate, minimal list of names. Opening the full people list would expose emails and sign-in details.

## API tokens

- A recognizable prefix lets code hosts spot a leaked token automatically.
- Only a hash is stored, and the token is shown once.
- A token can do what its scopes allow **and** what its owner's role allows, whichever is less.
- Command-line tools and AI agents can connect through a browser approval screen instead of a pasted token.

## Defences

- **Rate limits** are kept in the database and counted per action and visitor. For example, 10 passkey attempts a minute and 3 email links every 5 minutes. They rely on knowing the visitor's real address, so the operator must say which proxy to trust.
- **Forged requests.** A change made with a cookie must also carry a custom header or come from the same site. Token requests don't need this, because browsers don't attach tokens on their own.
- **Framing.** Other sites can't show the admin inside a frame.
- **Cookies** are locked to the exact host over HTTPS.
- **Sanitizing.** HTML is cleaned before display, and unsafe link schemes are refused.

## Outgoing requests

Every request the server makes goes through one function, whether for an import, a plugin or a link preview. This stops someone from using the server to reach private systems on its network.

- Each call states which hosts it may reach.
- The host name is looked up and the resulting address is checked. The connection then goes to that checked address, so a second lookup can't switch it.
- Every redirect is checked again, from the start.
- There are limits on time, size and number of redirects.
- Addresses chosen by the operator, such as their own file storage, may be private.

## Secrets

Secrets that must be readable again, such as an email password, are encrypted with a key from the environment. Several keys can be listed at once, so a key can be replaced gradually. The key is never part of a backup. Without it, everything restores except those secrets.

## Activity log

The core records only a few sensitive actions, such as site exports and plugin tools used by AI agents. Changes to content are recorded by an optional plugin.

## For PocketOrganizer

**Same idea**

- Permissions are checked by name on the server.
- Tokens are hashed and limited by both their own access and their maker's role.
- The install works fully without email.

**Different on purpose**

- Email and password in version 1. Passkeys need HTTPS and a fixed domain, which is hard on a home server's first evening. They come later.
- A setup code protects a new install.
- Permissions are set per person, with a level for each type. Four roles are only starting points. Types can be private.
- Nobody can give a permission they don't have.
- A command helps an Owner who is locked out.
- The activity log is built in, because the record is our product.

**Worth adding**

- **Show waiting invitations**, with resend and revoke, and one active link per address.
- **Never use up a link just by opening it.** Our invitations get pasted into chat apps, which open links to build previews. Require a button press for invitations and password resets.
- **Give tokens a recognizable prefix.**
- **Use one function for all outgoing requests**, with the checks above. Webhooks are our main use.
- **Add a "trusted proxy" setting**, so rate limits see real visitor addresses behind Caddy or a container host.
- **Decide whether backups include the app secret.** Our spec includes it, so a restore works in one step but the archive must be guarded like a password. Leaving it out is safer but breaks webhook signing until new keys are made. Suggested: keep it in, and offer to encrypt the archive with a passphrase.
