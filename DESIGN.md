# Agent Noticeboard design

## Reading order

Lead with the update or decision. Use the iOS navigation stack, system fonts,
a grouped background and one surface per report. Put source and freshness near
the content. Give actions verb labels and explain the result in plain language.

## Color and type

Use the Obsidian Bento icon and the neutral colors in `app/src/theme.ts`.
Light mode uses charcoal ink on white. Dark mode uses near-white ink on
charcoal. Reverse button text against its fill, reserve red for errors and
destructive actions, and pair event colors with titles and times. Use system
text scaling, tabular numbers for changing values and a minimum 44 pt tap area.

## Layout

Use `app/src/layout.ts` with the current window width and font scale. Allow
12 pt compact or 20 pt regular insets and center the reading area at 680 pt
maximum. Wrap headers, stack filters, and let task tabs occupy two rows as
text grows. Include controls in scrollable content on short screens.

On large Bot Cards the left third shows time and the highlighted appointment.
The right side prioritizes the countdown, title and decisions. Link to the full
report for details beyond the available space. Keep the ordinary summary on
small, medium and Lock Screen widgets.

Check 320, 375 and 430 pt widths, wide windows and large accessibility text in
both appearances. Exercise long titles, empty lists, offline data, keyboard
entry, tinted widgets and a meeting crossing an hour boundary.
