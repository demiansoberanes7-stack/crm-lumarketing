export const INTEGRATION_PROVIDERS = [
  "google_ads",
  "meta_ads",
  "ga4",
  "automation_rules",
  "automation_flows",
] as const;

export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export const MARKETING_INTEGRATION_PROVIDERS = [
  "google_ads",
  "meta_ads",
  "ga4",
] as const;

export type MarketingIntegrationProvider = (typeof MARKETING_INTEGRATION_PROVIDERS)[number];

export type IntegrationCapability =
  | "ads.read"
  | "ads.write"
  | "analytics.read"
  | "automation.run"
  | "webhook.send";

export type IntegrationAdapter = {
  readonly provider: IntegrationProvider;
  readonly label: string;
  readonly capabilities: readonly IntegrationCapability[];
  readonly requiredCredentials: readonly string[];
};

export const INTEGRATION_ADAPTERS: Readonly<Record<IntegrationProvider, IntegrationAdapter>> =
  Object.freeze({
    google_ads: {
      provider: "google_ads",
      label: "Google Ads",
      capabilities: ["ads.read", "ads.write"],
      requiredCredentials: ["customerId", "developerToken", "clientId", "clientSecret"],
    },
    meta_ads: {
      provider: "meta_ads",
      label: "Meta Ads",
      capabilities: ["ads.read", "ads.write"],
      requiredCredentials: ["accessToken", "adAccountId"],
    },
    ga4: {
      provider: "ga4",
      label: "Google Analytics 4",
      capabilities: ["analytics.read"],
      requiredCredentials: ["propertyId", "serviceAccountJson"],
    },
    automation_rules: {
      provider: "automation_rules",
      label: "Reglas de automatización",
      capabilities: ["automation.run"],
      requiredCredentials: [],
    },
    automation_flows: {
      provider: "automation_flows",
      label: "Flujos de automatización",
      capabilities: ["automation.run"],
      requiredCredentials: [],
    },
  });

export function isIntegrationProvider(value: string): value is IntegrationProvider {
  return (INTEGRATION_PROVIDERS as readonly string[]).includes(value);
}

export function isMarketingIntegrationProvider(
  value: string
): value is MarketingIntegrationProvider {
  return (MARKETING_INTEGRATION_PROVIDERS as readonly string[]).includes(value);
}

export function getIntegrationAdapter(provider: IntegrationProvider): IntegrationAdapter {
  return INTEGRATION_ADAPTERS[provider];
}

export function hasCapability(
  provider: IntegrationProvider,
  capability: IntegrationCapability
): boolean {
  return getIntegrationAdapter(provider).capabilities.includes(capability);
}
