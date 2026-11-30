import type { MailboxProvider } from "./types";

export interface GuideStep {
  title: string;
  description: string;
  videoSrc: string;
  expectedFile: string;
  actionLabel?: string;
  actionUrl?: string;
}

export interface ProviderGuide {
  provider: MailboxProvider;
  title: string;
  subtitle: string;
  steps: GuideStep[];
}

export const PROVIDER_GUIDES: Partial<Record<MailboxProvider, ProviderGuide>> = {
  gmail: {
    provider: "gmail",
    title: "Gmail App Password Setup",
    subtitle:
      "Google blocks your regular Gmail password for desktop apps. Follow these 4 quick steps to create a dedicated 16-character App Password.",
    steps: [
      {
        title: "Turn on 2-Step Verification",
        description:
          "Open your Google Account Security settings and make sure 2-Step Verification is turned ON. Google only unlocks App Passwords once 2-Step Verification is active.",
        videoSrc: "/guides/gmail/step-1.mp4",
        expectedFile: "public/guides/gmail/step-1.mp4",
        actionLabel: "Open Google Security",
        actionUrl: "https://myaccount.google.com/security",
      },
      {
        title: "Open the App Passwords page",
        description:
          "In your Google Account, search for \"App passwords\" at the top or click the button below to jump straight to the App Passwords page.",
        videoSrc: "/guides/gmail/step-2.mp4",
        expectedFile: "public/guides/gmail/step-2.mp4",
        actionLabel: "Open App Passwords",
        actionUrl: "https://myaccount.google.com/apppasswords",
      },
      {
        title: "Create a password for LegeRok",
        description:
          "Type \"LegeRok Relay\" as the app name and click Create. Google will generate a unique 16-character password in a yellow box.",
        videoSrc: "/guides/gmail/step-3.mp4",
        expectedFile: "public/guides/gmail/step-3.mp4",
      },
      {
        title: "Copy and paste the 16-character code",
        description:
          "Copy the 16-character password from Google and paste it into the Password field in LegeRok. Spaces are removed automatically, then click Test Connection.",
        videoSrc: "/guides/gmail/step-4.mp4",
        expectedFile: "public/guides/gmail/step-4.mp4",
      },
    ],
  },
};

export function formatMailboxError(
  rawError: string,
  provider: MailboxProvider
): { message: string; suggestGuide: boolean } {
  const lower = rawError.toLowerCase();

  if (
    provider === "gmail" &&
    (lower.includes("534") ||
      lower.includes("5.7.9") ||
      lower.includes("application-specific password") ||
      lower.includes("invalidsecondfactor"))
  ) {
    return {
      message:
        "That looks like your regular Gmail password. Google requires a 16-character App Password for desktop apps.",
      suggestGuide: true,
    };
  }

  if (
    lower.includes("535") ||
    lower.includes("authentication failed") ||
    lower.includes("invalid credentials") ||
    lower.includes("imap login failed")
  ) {
    return {
      message:
        provider === "gmail"
          ? "Gmail rejected the login. Double-check your email address and make sure you're using a 16-character App Password."
          : "Login failed. Double-check your email address, username, and password.",
      suggestGuide: provider === "gmail",
    };
  }

  return { message: rawError, suggestGuide: false };
}
