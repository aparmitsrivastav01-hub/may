import type { Metadata } from "next";

import AssistantExperience from "@/components/assistant/AssistantExperience";

export const metadata: Metadata = {
  title: "JARVIS \u2014 Assistant",
  description:
    "The JARVIS voice interface, powered by Gnani Prisma real-time speech recognition.",
};

export default function AssistantPage() {
  return <AssistantExperience />;
}
