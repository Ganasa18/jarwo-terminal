// The internet reference bank (collected 2026-11-06 by web search). Links:
// product and platform tags read from each title, moods left out because they
// were not seen. Shipped pictures: tags from looking at them. Pages without an open licence (Dribbble: all rights
// reserved) are links only: the owner opens one, pastes a screenshot on the
// canvas, and may keep it in the library for their own use. A picture is
// shipped with Buddy only when its licence allows it (CC0, CC BY with the
// credit shown, MIT/Apache kits), named in `license`.
import type { Tags } from "./draw-refs";

export interface BankLink {
  name: string;
  by: string;
  url: string;
  /** One shot, or a tag page with many. */
  kind: "shot" | "collection";
  tags: Tags;
  /** Set only for pictures shipped with Buddy: the licence, and the file under public/. */
  license?: string;
  file?: string;
}

export const BANK: BankLink[] = [
  // Pictures shipped with Buddy (public/design-bank, licences in NOTICE.md).
  { name: "Actual Budget, budget month", by: "Actual Budget (MIT)", url: "https://github.com/actualbudget/actual", kind: "shot", tags: { product: ["finance"], platform: ["web"], mood: ["serious"], density: ["dense"] }, license: "MIT, Copyright James Long", file: "design-bank/actual-budget.webp" },
  { name: "shadcn/ui dashboard", by: "shadcn/ui (MIT)", url: "https://github.com/shadcn-ui/ui", kind: "shot", tags: { product: ["dashboard"], platform: ["web"], mood: ["minimal"], density: ["balanced"] }, license: "MIT, Copyright (c) 2023 shadcn", file: "design-bank/shadcn-dashboard.webp" },
  { name: "shadcn/ui dashboard (dark)", by: "shadcn/ui (MIT)", url: "https://github.com/shadcn-ui/ui", kind: "shot", tags: { product: ["dashboard"], platform: ["web"], mood: ["minimal", "serious"], density: ["balanced"] }, license: "MIT, Copyright (c) 2023 shadcn", file: "design-bank/shadcn-dashboard-dark.webp" },
  { name: "shadcn/ui tasks", by: "shadcn/ui (MIT)", url: "https://github.com/shadcn-ui/ui", kind: "shot", tags: { product: ["productivity"], platform: ["web"], mood: ["minimal"], density: ["dense"] }, license: "MIT, Copyright (c) 2023 shadcn", file: "design-bank/shadcn-tasks.webp" },
  { name: "shadcn/ui tasks (dark)", by: "shadcn/ui (MIT)", url: "https://github.com/shadcn-ui/ui", kind: "shot", tags: { product: ["productivity"], platform: ["web"], mood: ["minimal", "serious"], density: ["dense"] }, license: "MIT, Copyright (c) 2023 shadcn", file: "design-bank/shadcn-tasks-dark.webp" },
  { name: "shadcn/ui cards", by: "shadcn/ui (MIT)", url: "https://github.com/shadcn-ui/ui", kind: "shot", tags: { product: ["productivity", "dashboard"], platform: ["web"], mood: ["minimal"], density: ["balanced"] }, license: "MIT, Copyright (c) 2023 shadcn", file: "design-bank/shadcn-cards.webp" },
  { name: "shadcn/ui cards (dark)", by: "shadcn/ui (MIT)", url: "https://github.com/shadcn-ui/ui", kind: "shot", tags: { product: ["productivity", "dashboard"], platform: ["web"], mood: ["minimal", "serious"], density: ["balanced"] }, license: "MIT, Copyright (c) 2023 shadcn", file: "design-bank/shadcn-cards-dark.webp" },
  { name: "shadcn/ui sign-in", by: "shadcn/ui (MIT)", url: "https://github.com/shadcn-ui/ui", kind: "shot", tags: { product: ["other"], platform: ["web"], mood: ["minimal"], density: ["airy"] }, license: "MIT, Copyright (c) 2023 shadcn", file: "design-bank/shadcn-authentication.webp" },
  { name: "shadcn/ui playground", by: "shadcn/ui (MIT)", url: "https://github.com/shadcn-ui/ui", kind: "shot", tags: { product: ["productivity"], platform: ["web"], mood: ["minimal"], density: ["airy"] }, license: "MIT, Copyright (c) 2023 shadcn", file: "design-bank/shadcn-playground.webp" },
  { name: "Fintech mobile banking app", by: "Justin Comstock", url: "https://dribbble.com/shots/23144973-Fintech-Mobile-Banking-App-UI", kind: "shot", tags: { product: ["finance"], platform: ["phone"] } },
  { name: "Fintech digital banking app", by: "MD. Azbin Islam", url: "https://dribbble.com/shots/22827918-Fintech-Digital-Banking-App-UI", kind: "shot", tags: { product: ["finance"], platform: ["phone"] } },
  { name: "Banking app case study", by: "Master Creationz", url: "https://dribbble.com/shots/17923423-Banking-App-Fintech-Mobile-App-Case-study", kind: "shot", tags: { product: ["finance"], platform: ["phone"] } },
  { name: "Fintech app UI", by: "Ofspace", url: "https://dribbble.com/shots/21093905-Fintech-App-UI", kind: "shot", tags: { product: ["finance"], platform: ["phone"] } },
  { name: "Fintech mobile app UI (tag)", by: "Dribbble", url: "https://dribbble.com/tags/fintech-mobile-app-ui", kind: "collection", tags: { product: ["finance"], platform: ["phone"] } },
  { name: "Health tracker app", by: "Excellent Webworld", url: "https://dribbble.com/shots/24416374-Health-Tracker-App-Design-Fitness-App-UI", kind: "shot", tags: { product: ["health"], platform: ["phone"] } },
  { name: "Health tracker UI", by: "Matt Benson", url: "https://dribbble.com/shots/2609113-Health-Tracker-UI", kind: "shot", tags: { product: ["health"], platform: ["phone"] } },
  { name: "Healthy tracker app", by: "Ian Frds", url: "https://dribbble.com/shots/23096957-Healthy-Tracker-App-UI-Design", kind: "shot", tags: { product: ["health"], platform: ["phone"] } },
  { name: "Fitness tracker app (tag)", by: "Dribbble", url: "https://dribbble.com/tags/fitness-tracker-app", kind: "collection", tags: { product: ["health"], platform: ["phone"] } },
  { name: "Health tracking app (tag)", by: "Dribbble", url: "https://dribbble.com/tags/health-tracking-app", kind: "collection", tags: { product: ["health"], platform: ["phone"] } },
  { name: "Ecommerce shopping app", by: "Pixpowder", url: "https://dribbble.com/shots/19957984-Ecommerce-Shopping-Mobile-App", kind: "shot", tags: { product: ["shopping"], platform: ["phone"] } },
  { name: "E-shop app UI kit", by: "App Innovation", url: "https://dribbble.com/shots/3789626-E-Shop-App-UI-Kit", kind: "shot", tags: { product: ["shopping"], platform: ["phone"] } },
  { name: "E-commerce mobile app", by: "Sahed Kawser", url: "https://dribbble.com/shots/16101680-E-commerce-Mobile-App", kind: "shot", tags: { product: ["shopping"], platform: ["phone"] } },
  { name: "Ecommerce app concept", by: "Ronas IT", url: "https://dribbble.com/shots/22241679-Ecommerce-App-Concept-UI-UX", kind: "shot", tags: { product: ["shopping"], platform: ["phone"] } },
  { name: "E-commerce mobile app", by: "Mouse Potato Lab", url: "https://dribbble.com/shots/18828574-E-commerce-Mobile-App", kind: "shot", tags: { product: ["shopping"], platform: ["phone"] } },
  { name: "Swiftwash laundry booking", by: "Orbix Studio", url: "https://dribbble.com/shots/23331697-Swiftwash-Mobile-App-UI-Booking-App-Desing-Orbix-Studio", kind: "shot", tags: { product: ["services"], platform: ["phone"] } },
  { name: "GoLundry laundry service", by: "Agensip", url: "https://dribbble.com/shots/24207456-GoLundry-Laundry-Service-Mobile-App", kind: "shot", tags: { product: ["services"], platform: ["phone"] } },
  { name: "Anywash laundry booking kit", by: "OpusLab Works", url: "https://dribbble.com/shots/18893871-3-App-UI-Kit-Multi-Vendor-Laundry-Booking-App-UI-Kit-Anywash", kind: "shot", tags: { product: ["services"], platform: ["phone"] } },
  { name: "On-demand laundry service", by: "Appening", url: "https://dribbble.com/shots/19369263-On-demand-Laundry-Service-App-UI", kind: "shot", tags: { product: ["services"], platform: ["phone"] } },
  { name: "Cleaning service app (tag)", by: "Dribbble", url: "https://dribbble.com/tags/cleaning-service-app", kind: "collection", tags: { product: ["services"], platform: ["phone"] } },
  { name: "Food delivery app", by: "Purrweb", url: "https://dribbble.com/shots/16895548-Food-Delivery-App", kind: "shot", tags: { product: ["food"], platform: ["phone"] } },
  { name: "Food delivery app", by: "DroitLab", url: "https://dribbble.com/shots/21708655-Food-Delivery-App-UI-Design", kind: "shot", tags: { product: ["food"], platform: ["phone"] } },
  { name: "Food delivery app UI", by: "Nick Buturishvili", url: "https://dribbble.com/shots/20877802-Food-Delivery-App-UI", kind: "shot", tags: { product: ["food"], platform: ["phone"] } },
  { name: "Food delivery app", by: "Roohi Koohi", url: "https://dribbble.com/shots/24086430-Food-Delivery-App-UI-UX-Mobile-Design", kind: "shot", tags: { product: ["food"], platform: ["phone"] } },
  { name: "Pizzicato food order case study", by: "Istie Iftear", url: "https://dribbble.com/shots/25643061-Restaurant-Food-Order-Delivery-App-Design-UX-UI-Case-Study", kind: "shot", tags: { product: ["food"], platform: ["phone"] } },
  { name: "Travel booking and trip planner", by: "Glasier Inc.", url: "https://dribbble.com/shots/25959915-Travel-Booking-Trip-Planner-App-UI-UX-Design", kind: "shot", tags: { product: ["travel"], platform: ["phone"] } },
  { name: "Travel app trip planner", by: "Excellent Webworld", url: "https://dribbble.com/shots/17726674-Travel-App-UI-Design-Video-Trip-Planner", kind: "shot", tags: { product: ["travel"], platform: ["phone"] } },
  { name: "Travel booking profile", by: "Sy Thong Nguyen", url: "https://dribbble.com/shots/22869446-User-Profile-UI-Design-Travel-Booking-App", kind: "shot", tags: { product: ["travel"], platform: ["phone"] } },
  { name: "Travel and hotel booking", by: "FocoTik", url: "https://dribbble.com/shots/25760524-Travel-and-Hotel-Booking-Mobile-App-UIUX-Design", kind: "shot", tags: { product: ["travel"], platform: ["phone"] } },
  { name: "Travel booking platform components", by: "Amplifyn", url: "https://dribbble.com/shots/7901317-Travel-booking-platform-UI-components", kind: "shot", tags: { product: ["travel"], platform: ["web"] } },
  { name: "Music player, mood based", by: "MultiQoS", url: "https://dribbble.com/shots/18169736-Music-Player-App-Design-UI", kind: "shot", tags: { product: ["media"], platform: ["phone"] } },
  { name: "Music player app", by: "Mallow Technologies", url: "https://dribbble.com/shots/6759198-Music-Player-App-UI", kind: "shot", tags: { product: ["media"], platform: ["phone"] } },
  { name: "Music player UI", by: "Kailash B", url: "https://dribbble.com/shots/6027058-Music-Player-UI", kind: "shot", tags: { product: ["media"], platform: ["phone"] } },
  { name: "Music player UI", by: "Katrina", url: "https://dribbble.com/shots/2725561-Music-Player-UI", kind: "shot", tags: { product: ["media"], platform: ["phone"] } },
  { name: "Podcast app (tag)", by: "Dribbble", url: "https://dribbble.com/tags/podcast-app", kind: "collection", tags: { product: ["media"], platform: ["phone"] } },
  { name: "Social media community app", by: "Nickelfox", url: "https://dribbble.com/shots/20810848-Social-Media-Community-Mobile-App", kind: "shot", tags: { product: ["social"], platform: ["phone"] } },
  { name: "Community app UI", by: "Amirul Islam", url: "https://dribbble.com/shots/21615247-Community-App-UI", kind: "shot", tags: { product: ["social"], platform: ["phone"] } },
  { name: "Chat app redesign", by: "Nihal Singh", url: "https://dribbble.com/shots/7898578-Chat-App-Mobile-UI-Redesign-and-Interaction", kind: "shot", tags: { product: ["social"], platform: ["phone"] } },
  { name: "Chat app concept", by: "Mahmood Sulaiman", url: "https://dribbble.com/shots/14581007-Chat-app-concept", kind: "shot", tags: { product: ["social"], platform: ["phone"] } },
  { name: "Chat UI (tag)", by: "Dribbble", url: "https://dribbble.com/tags/chat-ui", kind: "collection", tags: { product: ["social"], platform: ["phone"] } },
  { name: "Course learning app", by: "Marina Budarina", url: "https://dribbble.com/shots/16167505-Course-learning-app-ui", kind: "shot", tags: { product: ["education"], platform: ["phone"] } },
  { name: "Online course app", by: "Orizon", url: "https://dribbble.com/shots/16244904-Education-Online-Course-Mobile-App", kind: "shot", tags: { product: ["education"], platform: ["phone"] } },
  { name: "Education app", by: "Divyansh Kumar", url: "https://dribbble.com/shots/16984684-Education-App-UI", kind: "shot", tags: { product: ["education"], platform: ["phone"] } },
  { name: "E-learning app", by: "Pixel Navy", url: "https://dribbble.com/shots/16248413-E-learning-app-full-UI-design", kind: "shot", tags: { product: ["education"], platform: ["phone"] } },
  { name: "E-learning app (tag)", by: "Dribbble", url: "https://dribbble.com/tags/e-learning-app", kind: "collection", tags: { product: ["education"], platform: ["phone"] } },
  { name: "To-do task manager", by: "Arounda", url: "https://dribbble.com/shots/6581661-To-Do-App-Task-manager-concept", kind: "shot", tags: { product: ["productivity"], platform: ["phone"] } },
  { name: "Project and task manager", by: "intorque", url: "https://dribbble.com/shots/20996598-Project-Manager-Team-Manager-To-do-Lists-Task-Manager-App-UI", kind: "shot", tags: { product: ["productivity"], platform: ["phone"] } },
  { name: "To-do task manager kit", by: "App Innovation", url: "https://dribbble.com/shots/3822164-To-Do-Task-Manager-App-UI-Kit", kind: "shot", tags: { product: ["productivity"], platform: ["phone"] } },
  { name: "Task manager app (tag)", by: "Dribbble", url: "https://dribbble.com/tags/task-manager-app", kind: "collection", tags: { product: ["productivity"], platform: ["phone"] } },
  { name: "Task management app (tag)", by: "Dribbble", url: "https://dribbble.com/tags/task_management_app", kind: "collection", tags: { product: ["productivity"], platform: ["phone"] } },
  { name: "SaaS analytics overview", by: "Shakil Ahmed", url: "https://dribbble.com/shots/22658718-Saas-Dashboard-design-Overview-page-dashboard-Analytics-dash", kind: "shot", tags: { product: ["dashboard"], platform: ["web"] } },
  { name: "SaaS analytics dashboard", by: "Sagor Shopon", url: "https://dribbble.com/shots/15002837-SaaS-Analytics-Dashboard", kind: "shot", tags: { product: ["dashboard"], platform: ["web"] } },
  { name: "Business analytics SaaS", by: "Mahid", url: "https://dribbble.com/shots/24682966-Business-Analytics-Saas-Website-UI", kind: "shot", tags: { product: ["dashboard"], platform: ["web"] } },
  { name: "Analytics dashboard (tag)", by: "Dribbble", url: "https://dribbble.com/tags/analytics-dashboard", kind: "collection", tags: { product: ["dashboard"], platform: ["web"] } },
  { name: "SaaS dashboard (tag)", by: "Dribbble", url: "https://dribbble.com/tags/saas-dashboard", kind: "collection", tags: { product: ["dashboard"], platform: ["web"] } },
  { name: "Smart home and IoT kit", by: "HoangPts", url: "https://dribbble.com/shots/6628161-Smart-Home-and-IoT-App-UI-Kit", kind: "shot", tags: { product: ["other"], platform: ["phone"] } },
  { name: "Smart home UI kit", by: "InVision", url: "https://dribbble.com/shots/6057661-Smart-Home-A-digital-UI-kit-for-the-physical-world", kind: "shot", tags: { product: ["other"], platform: ["phone"] } },
  { name: "Smart home IoT dashboard", by: "Galaxy UX Studio", url: "https://dribbble.com/shots/18771433-Smart-home-IoT-dashboard", kind: "shot", tags: { product: ["other"], platform: ["web"] } },
  { name: "Smart home app", by: "Saad", url: "https://dribbble.com/shots/16252574-Smart-Home-App-UI-Design", kind: "shot", tags: { product: ["other"], platform: ["phone"] } },
  { name: "Smart home app IoT", by: "TriState Technology", url: "https://dribbble.com/shots/17968034-Smart-Home-App-IoT", kind: "shot", tags: { product: ["other"], platform: ["phone"] } },
];

/** Shipped pictures, as library items the agent can be given. */
export const BANK_PICTURES = BANK.filter((b): b is BankLink & { file: string; license: string } => !!b.file && !!b.license);
