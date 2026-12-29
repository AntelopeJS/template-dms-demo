/**
 * The kinds of event the activity feed lists, with the label and icon each is
 * drawn with.
 */
export const ACTIVITY_TYPES = [
  {
    value: "deal_won",
    label: "$helio.dashboard.activityTypes.dealWon",
    icon: "i-ph-trophy",
  },
  {
    value: "quote_sent",
    label: "$helio.dashboard.activityTypes.quoteSent",
    icon: "i-ph-paper-plane-tilt",
  },
  {
    value: "quote_accepted",
    label: "$helio.dashboard.activityTypes.quoteAccepted",
    icon: "i-ph-seal-check",
  },
  {
    value: "project_started",
    label: "$helio.dashboard.activityTypes.projectStarted",
    icon: "i-ph-hard-hat",
  },
  {
    value: "project_done",
    label: "$helio.dashboard.activityTypes.projectDone",
    icon: "i-ph-solar-panel",
  },
  {
    value: "ticket_opened",
    label: "$helio.dashboard.activityTypes.ticketOpened",
    icon: "i-ph-lifebuoy",
  },
  {
    value: "ticket_resolved",
    label: "$helio.dashboard.activityTypes.ticketResolved",
    icon: "i-ph-check-circle",
  },
  {
    value: "ticket_reopened",
    label: "$helio.dashboard.activityTypes.ticketReopened",
    icon: "i-ph-arrow-counter-clockwise",
  },
  {
    value: "invoice_paid",
    label: "$helio.dashboard.activityTypes.invoicePaid",
    icon: "i-ph-currency-eur",
  },
  {
    value: "invoice_overdue",
    label: "$helio.dashboard.activityTypes.invoiceOverdue",
    icon: "i-ph-warning-circle",
  },
] as const;
