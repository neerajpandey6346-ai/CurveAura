import { Suspense } from "react";
import { Result } from "@/components/result";
import { Loading } from "@/components/ui";

export default function ResultPage() {
  // The id is only known at request time, so the reader sits behind Suspense.
  return (
    <Suspense fallback={<Loading />}>
      <Result />
    </Suspense>
  );
}
