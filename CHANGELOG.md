# Changelog

## 0.40.0

- Trips: the page now reads one all-trips sheet ("Travel expenses (all trips)"). A trip picker (All trips, then each trip from the Trips tab) filters the totals, the totals by category and the expense list. A "Move-related only" toggle uses the Trips tab's Yes/No column. Totals by year are shown, computed from the rows. A new trip needs only a row on the Trips tab.
- Trips: columns are matched by header name, not position, and a missing required column is named in the error message. The Summary and By year tabs are no longer read. Runway still never writes to the sheet.
- Trips: a one-time "Choose trip sheet" is needed on each device for the new sheet. The old Nashville entry stays in config.js for now and can be deleted once the new one works.
- Fix: ticking a task done (and un-ticking it) wrote nothing to the sheet in 0.39.0, because a later helper named `cell` replaced the one used for writing. Fixed by renaming the Trips helpers.

## 0.39.0

- Requirements: a requirement whose Priority in the Requirements tab says "Preference" is now counted apart when it is not met. The home summary reads, for example, "12 of 38 requirements met, 3 not met, 2 preferences not met", and the Requirements list and Compare view show "N preferences not met" as a separate count. A failed preference is no longer shaded as a failure. A Priority that says "Must" still counts as a failed requirement and still flags the home. Priorities that are blank behave as before.

## 0.38.8

- Requirements: when a hand check and a tour answer disagree and both are dated the same day, Runway now shows "Conflict" ("Requirement: check it") and counts it as unknown, instead of quietly letting the hand check win. The message says the two are dated the same day. Tap Yes or No to settle it. A hand check dated after the tour, or a tour after the hand check, still wins as before.

## 0.38.7

- Home details: the facts (Address, List price, Square feet, Enclosed WC, HOA monthly, Decision, Contact, Added, Home ID) are now laid out as label and value on the same row, in a table-like grid with thin dividers. Before, each label sat in its own grid cell, so a value could land on the next line, away from its label.

## 0.38.6

- Housing cards: the "Added <date>" tag is gone from the card summary, because next to a Rejected tag it read like the date of the rejection. The date is now an "Added" line in the opened card details.
- Housing cards: a rejected home shows "Reason: ..." on the card. When the reason is "Other (explain in Notes)", the card shows the note you wrote with it (the "Other: ..." text in Notes) instead of the generic wording.

## 0.38.5

- Builders compare table: the builder names (column headings) and the row labels stay in view while you scroll the table, which now scrolls inside its own frame.
- A page left open for more than 10 minutes shows a notice when you switch back to it ("This page was loaded at ... Choose Refresh"), because statuses are read from the sheet once per load and can be out of date after you change homes in the sheet.

## 0.38.4

- Housing: the Builder and City dropdowns now list every builder and city, even when all of its homes are in rejected cities. Those entries read, for example, "Goodall Homes (0, hidden: rejected city)". Choosing one explains that the homes match but are in a rejected city, and points to the Show homes in rejected cities button. Counts and the status chips still cover only the homes you can see.

## 0.38.3

- Clearer Housing filters. The status chip is now "Toured, undecided" (homes you visited and have not decided on), and the second row is labelled Visits with the chips Visited and Not visited yet. The two rows are also labelled Status: and Visits:, so Toured (2) and Visited (8) no longer look like the same thing. The help text under them was rewritten.
- Fixed: a Visit Date in the future (a planned visit typed into Home Listing) no longer counts as visited, no longer shows a Toured tag, and no longer appears in Chronology or Compare as toured.

## 0.38.2

- Fixed: Save tour (and any other save) could stay disabled forever. If the Google sign-in had expired and Google never answered the quiet refresh (for example a blocked pop-up), Runway waited without end and the button stayed greyed out. Runway now stops waiting after 20 seconds, shows "Your sign-in expired and Google did not respond. Sign in again, then save.", and re-enables the buttons. Your tour answers are kept on the device.

## 0.38.1

- Fixed: a requirement checked by hand before a tour no longer hides a different answer logged on the tour. If the check has a Checked on date, the newer of the check and the visit date wins. If it has no date, the requirement shows Conflict, with a note of what each says, until you tap Yes or No. Conflicts count as unknown in the totals.
- Fixed: Requirement met and not met tags in Tour notes now appear only on the newest visit, not on older ones.
- Tour notes no longer repeat Home Identification, Community, Address and Which home under Other.

## 0.38.0

- New: a Tour notes section on each home's card (Housing page), under the facts and above Requirements. It shows every answer logged for the home from the Home Tour Notes tab, grouped by room (Outside and lot, Kitchen, Primary suite, Primary bath, and so on), newest visit first, with the visit date and decision. Blank answers are hidden. Answers that feed a requirement also show Requirement met or Requirement not met.
- New: View tour notes button on each tour in the Completed filter of the Tours page. It opens the home's card with Tour notes already open.

## 0.37.0

- New: a Completed filter on the Tours page, next to All, Confirmed, Requested and Planned. It lists tours you have already logged (Status Done in the Tour Plans tab), newest day first, with the time, notes, Open home and Directions. The other filters still show only upcoming and not-yet-logged tours. Search works inside Completed too.

## 0.36.0

- New: a read-only Trips page. Trips are listed in config.js (id, name, spreadsheetId, startDate, endDate). Each trip page shows the trip total (from the "Grand total" row on the Summary tab) and item count, a row per category with a share bar, largest first (categories at $0 are behind a toggle), and the expense list as cards on a phone and a table on wide screens. You can sort by date, amount or merchant, filter by category and date range, and see the filtered total.
- The first time you open a trip, choose its sheet once with the Google file chooser (Runway still uses the narrow drive.file permission; nothing about sign-in changed). Runway only reads the sheet, with one request for Summary!A2:C and Expenses!A2:H, and never writes to it. The Open sheet link is hidden in View only mode.
- Handles an empty sheet, a missing or expired sign-in, no access, being offline, notes that start with Pending, blank rows, refunds (negative amounts), US dollar formatting and local dates.
- Chronology now shows an entry on each trip's start date.
- Privacy policy updated to mention the read-only trip sheets.

## 0.35.3

- Layout: the search box and Ask Claude bar is back below the navigation bar. It still stays pinned to the top of the screen once you scroll past the navigation.

## 0.35.2

- Layout: the search box and Ask Claude bar stays pinned to the top of the screen while you scroll.

## 0.35.1

- Layout: the search box and Ask Claude button now sit at the very top of the page, above the navigation bar.

## 0.35.0

- Tours page: a search box finds tours by builder, model, community, city, contact name or note, and filters as you type. Status chips (All, Confirmed, Requested, Planned) show a count and narrow the list. The search and chip filters work together, and a Showing n of N line and a Clear button appear while a filter is on. The rejected-city warning always stays visible, and the .ics download still includes every upcoming tour. The filters reset when you leave the page.

## 0.34.2

- Builders, Cities and Compare homes now start with a row of links (Housing, Builders, Cities, Compare homes) so you can move between them in one tap. The current page is highlighted.

## 0.34.1

- Builders page: a builder whose homes are all in rejected cities shows a No active cities tag and a note on its card. A builder with some homes in rejected cities shows how many. Compare builders gains an Active cities row.

## 0.34.0

- Reject a city. Add Status, Reason and Rejected on columns to the Cities tab. A city marked Rejected is collapsed into a Rejected cities section on the Cities page, left out of Compare cities, and its homes are hidden from Housing and Compare homes. A Show homes in rejected cities button on Housing brings them back. Nothing is deleted. Editors can reject (with a required reason) or restore a city from its card.
- Homes in a rejected city carry a City rejected tag. The Tours page warns about any planned tour in a rejected city. Search labels rejected cities and their homes.

## 0.33.1

- Tours page: a time with a trailing "CT" is now read correctly, and a tour whose time cannot be read sorts last instead of first.

## 0.33.0
- New: a Tours page in the top menu (after Housing). It lists every planned tour day by day with the time, home, status (Requested, Planned or Confirmed, as typed in the Tour Plans tab), notes and the buttons you need on the road: Open home, Directions, Call, Add to Google Calendar and Log a tour. Tours whose date has passed and that are not yet logged appear in their own list. A button downloads the whole plan as one calendar file, and another prints it.
- Tour times are now treated as Central time (Tennessee) in the Google Calendar buttons and the calendar files, so they show at the right hour even if your calendar is set to Eastern.
- The Overview's Upcoming tours card links to the new page, and a planned tour found by search opens the Tours page.

## 0.32.0
- New: Cities page, read from an optional Cities tab in the home-search sheet (headers: City, State, County, Location ID, Property tax rate, Median home price, Hospital access, Hospital note, Crime, Crime note, Climate risk, Climate note, Diversity, Diversity note, Notes, Last checked, Sources). One expandable card per city with its details and your homes there (each opens its card on Housing), sorted by number of open (not rejected) homes.
- New: Compare cities. Pick two or three cities and see them side by side: tax rate and the yearly tax on a $500,000 home, median price, hospital access, crime, climate, diversity, how many of your homes are open or rejected there, and the price range of the open ones. A button picks the cities with the most open (not rejected) homes.
- A Cities button on the Housing page, and cities are included in search.
- Homes are matched to cities by the city name (or the Location ID) in the Home Listing tab.

## 0.31.0
- The homes on the Housing page are now listed alphabetically by builder, then plan and community. A new Sort box beside the City filter lets you switch to the old order (by status, then Home ID) or to newest added first. The choice lasts until you reload the page.

## 0.30.1
- The Compare homes side by side and Builders buttons on the Housing page now sit below the filters and their explanation, just above the list of homes, instead of at the top of the page.

## 0.30.0
- New: a links row at the top of each expanded home card and at the top of the tour page: Open listing, Redfin (from the Redfin URL column), Directions (a Google Maps link built from the sales center address, or the home's address if there is none), Call (from the Tel. # column, dials from a phone) and Email (shown only when the Home Listing tab has a Contact Email column). The Open listing button no longer sits at the bottom of the card.
- Only https links and well-formed phone numbers and email addresses are turned into links.

## 0.29.1
- Fixed: there was no way out of a search. A Close search button now appears in the search bar while you are on the results page, with a Close search and go back button on the results page itself. Both clear the box and return you to the page you searched from. Pressing Escape in the box does the same, and a Clear button appears when you have typed something on any other page.
- The search box now empties by itself when you leave the results page, for example by opening a result or choosing a menu item.

## 0.29.0
- New: Compare builders on the Builders page. Pick two or three builders (a "Pick my To-tour builders" button chooses the ones marked priority 1) and see them side by side: vetting, trip priority, ratings, GuildQuality, warranty, references, your homes from each, what to ask at the visit, notes, division, website and when each was last checked. On narrow screens the table scrolls sideways.

## 0.28.0
- New: Builders page, read from an optional Builders tab in the home-search sheet (headers: Builder, Division, Website, GuildQuality, GuildQuality link, Other ratings, Warranty, References, Vetting status, Notes, Last checked, Sources, Ask at the visit, Trip priority). One expandable card per builder, sorted by trip priority, with a filter by vetting status (Approved, Pending, Concern), an "Ask at the visit" box, your homes from that builder (each opens its card on the Housing page) and recent contacts. Reached from a Builders button on the Housing page and from search results.
- New: each home's card shows a vetting badge for its builder ("Builder: Approved", "Pending" or "Concern") and a builder box with the rating summary, the questions to ask and a link to the builder's page.
- New: the Compare page has Builder vetting and Builder rating rows, and the Builder room of the tour page shows the builder's questions at the top, so they are in front of you during the visit.
- New: builders are included in search.
- Read-only for everyone. Edit builders in the sheet.

## 0.27.0
- New: a Search box under the header on every page. It looks through homes (including notes and rejection reasons), tour notes, contacts, planned tours, tasks, decisions, journal entries, documents and videos, and requirements. A result shows the matching words highlighted, and every word you type must match. Everything runs in your browser on data Runway has already loaded, so nothing is sent anywhere, and Viewers see only what they can already see.
- Choosing a home, tour, contact or planned tour opens that home's card on the Housing page and scrolls to it. Other results open their page, and a document result opens its link.
- New: an Ask Claude button beside the search box, and on the results page. It opens claude.ai in a new tab with your typed question and the names of your two sheets filled in, so Claude can answer from your sheets using your own Google access. Runway does not send your data. The question is also copied, in case the box opens empty.
- The privacy policy describes both.

## 0.26.0
- The Documents page is now "Documents and videos" and is laid out as a list instead of a table. Each item shows its Type tag (Video, Document, Article, Form or Other), its workstream, the link as a title, an optional one-line note, and who added it and when. Newest first.
- New: a search box, and Type and Workstream drop-down filters with a count ("3 of 12 items"). Everyone, including Viewers, can search and filter.
- New: adding a link asks for a Type and an optional one-line Note. A YouTube or Vimeo link is set to Video for you. The Type and Note are saved to optional Type and Notes columns in the Documents & Links tab; until those columns exist, the form says how to add them. Rows with no Type count as Document.

## 0.25.0
- Housing: new Builder and City filters (drop-down lists) and a tour filter (Toured, Not yet toured). A home counts as toured when it has a Tour Notes entry or a Visit Date, whatever its status.
- All the filters work together, and the counts next to each choice update to match the others, so every number is what you would see if you picked it. A Clear filters button appears while any filter is on.
- New: an Edit notes section on each home's card for people with edit access, so a home's Notes can be changed from Runway. If the cell was changed in the sheet after the page loaded, the save is refused and the page refreshes.
- New: choosing the rejection reason "Other (explain in Notes)", on a status change or on the tour page, now asks for a few words, which are added to the end of the home's Notes as "Other: ...".
- A note under the filters explains the difference between the status filter (where a home stands now, so a home toured and rejected counts as Rejected) and the tour filter (which homes have been toured).

## 0.24.0
- Each home card header has an arrow that points down when the card is closed and up when it is open, so it is clear the header can be tapped to open or close it.
- A Collapse all button next to the status filters on the Housing page closes every open home card, and the sections inside them, and returns to the top of the list.

## 0.23.2
- Fixed: a time entered on a planned tour could be lost without any message (the Time cell stayed empty and the calendar event came out all day). The time is now picked from a list of half-hour times (7:00 AM to 7:30 PM, or "No set time"), so it can never be left half-filled. A time Runway cannot read is refused with a message, and the confirmation says exactly what was saved, for example "Tour planned for 10/30/2026 at 1:00 PM" or "(no time set, so the calendar event will be all day)".

## 0.23.1
- Fixed: a planned tour with a time was added to the calendar as an all-day event. Google Sheets returns a saved time with seconds ("1:00:00 PM"), which Runway did not recognize. Runway now reads times with or without seconds, and in 24-hour form, and shows them as "1:00 PM".

## 0.23.0
- New: planned tours. On each home's card, people with edit access can plan a tour with a date, an optional time and a note. Plans are saved in an optional Tour Plans tab in the home-search sheet (headers: Home ID, Planned date, Time, Note, Status, Planned by, Planned on).
- A planned tour shows as a "Tour planned" tag on the home's card, as an Upcoming tours card on the Overview (with a note about plans whose date has passed and were never logged), and as a Planned event in the Chronology. Everyone, including Viewers, sees them.
- Add to Google Calendar opens Google Calendar with the tour's title, time, address and builder contact filled in; Download .ics creates a calendar file for Apple Calendar or Outlook. Runway does not connect to your calendar.
- Logging a tour for the same date closes its plan automatically. A plan can also be cancelled.
- Fixed: since 0.14.0 the screen was not redrawn after a quick change (a status change, a requirement check, a task check-off, cancelling a plan). The change was always saved correctly, but the page stayed stale until the next refresh. It now redraws straight after saving.
- The privacy policy describes the calendar buttons.

## 0.22.0
- The status filter chips on the Housing page now show how many homes are in each status, for example All (15), Active (6), Rejected (7), the same counts as the Overview.
- Each home's card shows the date it was added, taken from the Timestamp column of the Home Listing tab (for example "Added 10/24/2026"). A home with no timestamp shows nothing.

## 0.21.0
- Removed the "Open in Google Sheets" buttons from the Sheets page and the "Open the sheet" button from the Housing page. Runway no longer links to the underlying sheets.

## 0.20.1
- Reverted the sheet choosing to how it worked in 0.19.0 (and 0.16.1): the first screen asks for the home-search sheet, the planning sheet is chosen from the Overview or the Sheets page, and choosing the wrong file shows "That does not look like the right sheet" with a Choose sheet button.
- The 0.20.0 two-slot "Connect your sheets" screen and automatic filing by tab names are removed. Everything else is unchanged from 0.19.0.

## 0.20.0
- Clearer, forgiving sheet choosing. The first screen now reads "Connect your sheets" and shows both slots, the home-search sheet and the planning sheet, each marked Connected or Not connected yet, with the tabs to look for.
- One Choose a sheet button works for both. After you pick a file, Runway reads its tab names and puts it in the right slot, so you can choose the two files in either order, and choosing the wrong one first (for example the planning sheet where the home-search sheet was expected) is simply accepted and filed correctly.
- A file with neither set of tabs is refused straight away, with the tabs it does have, instead of failing later with a tab error.
- The Sheets page shows the tabs each slot expects, and the confirmation message says which slot a file went into and what is left to choose.

## 0.19.0
- Cleanup for retiring the Google Forms. The "Add or update" card on the Housing page and the per-home form buttons appear only while Form links are in the Links tab, so removing the links removes the buttons. The hint about adding Form links is gone.
- After adding a home, the reminder to add it to the Forms' "Which home?" dropdown appears only while Form links are still in the Links tab.
- Footer and Requirements wording no longer refer to the Forms.

## 0.18.0
- New: Log a tour is now a full-screen page, reached from a button on each home's card. It is organized room by room: Outside and lot, Living areas, Kitchen, Laundry, mud room and garage, Primary suite, Primary bath, Utilities, package and HOA, Builder, and Overall. Tap the room you are in; each room chip shows how many answers you have given there. Previous and Next buttons walk you through.
- Every Tour Notes question is covered (all the columns the Tour Form fills): Yes or No taps, pick-one chips, tick boxes for appliances, type-or-tap suggestions built from your past answers, notes and numbers. A question only appears if its column exists in the sheet.
- Your answers are saved on the device as you go, so a lost signal or a locked screen does not lose a tour. They are cleared when you save, discard, or sign out. A card shows "Continue your tour draft" while one is waiting.
- Runway writes one Tour Notes row in the Form's own columns, leaves the blank gap and Home ID formula columns alone, and keeps the earlier safeguards (visit date required, one tour per home per day, plain-text escaping, optional status sync with rejection reasons).
- The privacy policy now describes the saved draft.
- Fixed: this replaces the smaller in-card form from 0.17.0.

## 0.17.0
- New: each home's card has a Log a tour form for people with edit access (stage 1 of replacing the Tour Notes Form). It asks for the visit date, a one-tap Yes or No on up to 19 features you check on a visit (only those with a matching column in the Tour Notes tab), an overall impression, pros, cons, HOA, a Decision and optional decision notes.
- Runway writes one row to the Home Tour Notes tab in the Form's own columns: home identification, community, address, "Which home?", who logged it and when. The blank gap column and the Home ID formula column are left alone, so the Home ID fills in by itself.
- The home's requirements checklist and the Compare page use the new answers straight away.
- Optional (on by default): also set the home's status in Home Listing to the Decision. Choosing Rejected asks for at least one reason.
- Safeguards: a visit date is required, a second tour of the same home on the same date is refused, and typed text is saved as plain text.
- Not in stage 1: the remaining Form fields (lot, package and kitchen details, appliances list, builder vetting). Keep using the Form for those until stage 2.

## 0.16.1
- Fixed: choosing the wrong file as the home-search sheet or the planning sheet (a file without the tabs Runway needs) left the person stuck, with no way to choose again. The error now says "That does not look like the right sheet" and offers a Choose sheet button (Choose planning sheet for the planning sheet).
- Fixed: the Sheets page now opens even when a sheet failed to load, and shows the name of the file that was chosen, so a wrong choice can always be changed.

## 0.16.0
- New: Compare homes page. Pick up to six homes (Active homes are chosen to start) and see them side by side: status, community, list price, price with upgrades, price per square foot, size, bedrooms and baths, garage, HOA, when toured, the tour decision, latest contact, open follow-up, pros, cons and the listing link.
- New: when the planning sheet's Requirements tab is connected, the comparison includes a Requirements section with each home's met, not met and unknown counts and a Yes, No or ? for every requirement. A switch shows only the requirements where the chosen homes differ.
- Read-only for everyone. Reached from a "Compare homes side by side" button on the Housing page and a "Compare these homes" button on the Overview.
- On narrow screens the table scrolls sideways and its row labels stay in place.

## 0.15.0
- New: each home's card has a "Log a contact" form for people with edit access. It records who you spoke with (filled from the home's contact), the date, how (in person, email, phone, text, online form), direction (inbound, outbound, meeting), subject, summary, an optional https link, and whether action is required, with the next action and due date. Runway writes the same row your Contact Form writes, with "Which Home?" set from the home, so the Home ID fills in by itself.
- Runway writes only the Contact Form's own columns. The blank gap column and the Home ID formula column are left alone.
- New contacts appear on the home's card and, when action is required, under Open follow-ups on the Overview.
- Fixed: the notice shown after adding a home now sits in a fixed bar at the bottom of the screen, so it is visible wherever you are on the page.

## 0.14.0
- New: editors can add a home from the Housing page. Runway gives it the next Home ID, adds it to the Home Listing tab with status Researching (or the status you choose), and records who added it. It fills Style and Garage with the most common values already in the sheet. Duplicate homes (same builder, model and community, or the same listing link) are refused.
- New: after adding a home, a notice reminds you to add the new "HOME-### Builder: Model" option to the "Which home?" dropdown in the Tour and Contact Forms, which the pre-filled buttons need.
- Fixed: a message such as "Give the task a title" no longer redraws the page and clears what you typed. Typed text in every add form (task, decision, journal, document, home) survives a redraw, and each form stays open.
- Changed: messages now appear without redrawing the page.

## 0.13.0
- New: each home's card has a Requirements checklist. Every requirement shows Yes, No or Unknown. Answers come from the home's latest Tour Notes entry when the requirement is linked to a Yes/No Tour Notes column, and from checks that people with edit access record in Runway. A check made in Runway overrides the Tour Notes answer, and tapping the same button again clears it.
- New: the card shows a count, for example "21 of 38 requirements met, 2 not met". It is highlighted when a requirement marked Must is not met.
- New: Requirements tab gets three optional columns: Req ID (permanent ID), Tour field (the Tour Notes column that answers it) and Meets when (Yes, or No for requirements like "center island without a main sink").
- New: checks are saved in a Home Checks tab in the home-search sheet (Home ID, Req ID, Requirement, Result, Note, Checked by, Checked on). Until that tab exists, checklists are read-only and editors see how to add it.
- Viewers see the same checklist with no buttons.

## 0.12.0
- New: Requirements page, read from an optional Requirements tab in the Runway planning sheet (headers: Section, Group, Requirement, Detail, Where it is tracked, Priority). Requirements are grouped by section, with a tag for where each is checked (Tour Notes, Home Listings, Pre-qualify, Not captured) and a Must or Nice tag when a Priority is filled in.
- New: filter by where a requirement is tracked, and search by text.
- Read-only for everyone. Until the tab exists, the page explains how to add it.

## 0.11.0
- New: when you change a home's status, a checkbox (on by default) also sets the Decision in that home's latest Tour Notes entry to match. Runway checks both rows still belong to the Home ID, then writes the Home Listing and Tour Notes cells in one save.
- New: when the Tour Notes Decision and the Home Listing status disagree, the home's card says so.
- The latest tour is the one with the most recent Visit Date. Homes with no Tour Notes entry get no checkbox.
- Changed: a home's card now shows the Decision from its latest tour, not its first.

## 0.10.0
- New: people with edit access can add a document link from the Documents page. Runway appends a row to the Documents & Links tab with title, link, workstream, optional home, owner, sensitivity and review date, and fills in "Added by", "Added on" and the Drive file ID (when the link is a Drive or Docs link).
- Safeguards: the link must start with https://, a link already in the list is refused, and typed text is saved as plain text.
- Runway only adds the link. It does not change who can open the file in Drive.

## 0.9.0
- New: choosing Rejected for a home on the Housing page opens a checklist of reasons, the same nine as the Rejected Reason question in the Home Listing Form. At least one is required. Runway writes the status and the reasons together, comma-separated, in one save.
- New: changing a rejected home to another status clears its reason, and the card says so.
- New: you can change a rejected home's reasons without changing its status.
- Includes everything from 0.8.1 (security fixes, privacy page wording).

## 0.8.1
- Security: text typed in the app is saved to the sheets as plain text. A task title, note or journal entry that starts with =, +, - or @ could previously have been read by Google Sheets as a formula. The app now adds a leading apostrophe so it stays text.
- Security: Runway refuses to run inside a frame on another website, which blocks clickjacking.
- Fixed: the "You are here" marker now appears in the Chronology even after the target date has passed.
- Privacy policy: states that the pages load fonts from Google Fonts, which means Google sees the visitor's IP address.

## 0.8.0
- New: people with edit access can change a home's status from its card on the Housing page. Runway writes the new status to that home's row in the Home Listing tab, after confirming the row still belongs to that Home ID.
- Changed: a home's card stays open and the page keeps its place after saving.
- Only the six standard statuses can be chosen: Researching, To tour, Toured, Active, Rejected, Purchased.

## 0.7.0
- New: each home also gets a "Log a contact here" button when the Links tab has a row named for the contact Form with its Prefill field filled in. Any Housing forms row with a Prefill field gets a per-home button.
- Changed: the per-home buttons no longer require the row name to contain "tour".

## 0.6.0
- New: each home on the Housing page has a "Log a tour here" button for people with edit access. It opens your Tour Notes Form with that home already chosen in the "Which home?" question.
- Setup: the Links tab gets a fourth column, Prefill field, holding the Form question's field code (it looks like entry.1234567890) on the "Log a tour" row.

## 0.5.0
- New: the Housing page has an "Add or update" card for people with edit access, with buttons that open your Google Forms (add a listing, log a tour, log a contact) and the sheet itself.
- The form links are read from an optional Links tab in the Runway planning sheet, not from this public site, so they stay private. Only Google Forms links are used.

## 0.4.0
- New: Journal page. People with edit access can add dated entries, and everyone can read them. Entries also appear in the Chronology and as "Latest journal entry" on the Overview.
- New: the Runway planning sheet needs a tab named Journal with the headers Entry ID, Date, Title, Detail, Logged by. Until it exists, the Journal page explains what to add and everything else keeps working.
- Changed: "Homes to tour" is now its own card on the Overview.

## 0.3.0
- New: Tasks and Decisions pages, read from a separate Runway planning sheet.
- New: people with edit access can check off tasks, add tasks, add decisions, and record decisions. People with view access can read everything and change nothing.
- New: Overview shows task progress, the next five open tasks, and open decisions.
- New: Chronology includes finished tasks and recorded decisions.
- New: Sheets page to choose or change each connected sheet.
- New: version number in the footer and on the Sheets page, and version tags on the page's file links so a new version loads without a forced refresh.
- Changed: status names such as "To tour" match regardless of capitalization.
- Changed: the privacy policy now says that people with edit access can have Runway change the planning sheet when they take an action.

## 0.2.0
- Removed personal details from the public files.
- Added the privacy policy page and links.

## 0.1.0
- First read-only version: Overview, Housing, Chronology, Documents.
