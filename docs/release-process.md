# Release process: from our dev environment to the client's

ONEBET 360 is built in a dev environment in our own tenant. The client's environments live in their tenant, and we have no access to them. Each release reaches the client as a **managed solution zip**. We export it, send it to them, and their admin imports it.

## What a release carries

| Moves with the solution | Doesn't move |
| --- | --- |
| Tables, columns, choices, relationships (`obt_` prefix) | Records: Designers, Jobs, allocations, settings rows |
| The model-driven app, its forms, views and pages | Users, and which security role each user has |
| The capacity timeline PCF component | Connections (they're signed in as a person) |
| Security role definitions | Environment-level settings, such as turning auditing on |
| Cloud flows, connection references, environment variables | DLP (data) policies |

A component reaches the client only if it's in the ONEBET 360 solution. Anything made in the default solution, or in the maker portal without picking the solution first, stays behind.

## Rules while building

1. **Make everything inside the ONEBET 360 solution**, with the publisher from ticket 01 (prefix `obt`). The publisher must never change, or the client's environment will treat the next import as a different solution.
2. **Put nothing tenant-specific in the solution itself.** Email addresses, Teams team and channel ids, and URLs go in **environment variables**. Flows reach Outlook, Teams and Power BI through **connection references**, never direct connections.
3. **Keep the repo's solution source in step with dev.** After changing anything in the maker portal, run `pac solution sync` in the solution project and commit the result.
4. **Never send the sample team.** `seed.ts` is test data for dev only. The client loads their own Designers, Skills, offices and holidays.

## Cutting a release (us)

Run these in our dev environment, with the `onebet360-dev` pac profile selected (`pac auth select --name onebet360-dev`). `<solution>` is the solution's unique name.

1. **Bump the version.** Versions are `major.minor.build.revision`, and the client's environment only accepts an import whose version is higher than the one it has.

   ```sh
   pac solution online-version --solution-name <solution> --solution-version 1.1.0.0
   ```

2. **Export it as managed.**

   ```sh
   pac solution export --name <solution> --managed --path releases/<solution>_1_1_0_0_managed.zip
   ```

3. **Run the solution checker** and fix anything rated High or Critical.

   ```sh
   pac solution check --path releases/<solution>_1_1_0_0_managed.zip
   ```

4. **Make the deployment settings template.** This lists every connection reference and environment variable the client has to fill in.

   ```sh
   pac solution create-settings --solution-zip releases/<solution>_1_1_0_0_managed.zip --settings-file releases/<solution>_1_1_0_0_settings.json
   ```

5. **Test the zip in a clean environment if you can.** Import it into a second, empty environment in our tenant. That's the closest we get to the client's first import, and it catches anything left outside the solution.
6. **Tag the commit** with the version (`git tag release/1.1.0.0`) so we know what source each zip came from.
7. **Send the client** the zip, the settings template, and release notes (see below).

## Release notes to send

- Version, and the version it upgrades from.
- What changed, in terms a Lead would recognise.
- New connection references or environment variables, and the value each one needs.
- New security roles, or changes to existing ones, and who should have them.
- Any one-off steps after import, such as data to load or a flow to switch on.

## Importing a release (the client's admin)

The person importing needs **System Administrator** or **System Customizer** in the target environment.

1. In make.powerapps.com, pick the environment, then **Solutions → Import solution** and choose the zip.
2. When asked, choose a connection for each **connection reference** (signed in with their own account) and enter a value for each **environment variable**.
3. For a later release, choose **Upgrade**. This also removes anything we deleted from the solution.
4. Turn on any flows that are off after import.
5. Assign the security roles (Lead, Designer, Program Coordinator) to the right people.

If the admin prefers the CLI, the settings template can be filled in and passed to `pac solution import --path <zip> --settings-file <settings.json>` instead of steps 1 and 2.

## Before the first release

The client's admin has to have these in place before the first import works:

- An environment with **Dataverse** turned on.
- **Auditing** turned on for the environment, since the spec relies on it for allocations and Jobs. The tables' audit settings come with the solution, but the environment switch doesn't.
- A **DLP policy** that lets Dataverse, Office 365 Outlook or Microsoft Teams, and Power BI be used together. If it doesn't, the import may succeed but the notification flow won't turn on. Ask them for this early, since it can change the design.
- Their own data: Designers with their Skills, Division and office, Skills, and regional public holidays. A Planning settings record is optional, since the defaults apply without one.

## Rolling back

A managed solution can't go back to an older version. Fix the problem and send a higher version.

**Never ask the client to delete the solution to undo a release.** Deleting a managed solution deletes its tables, and with them every Designer, Job and allocation in the client's environment.
