import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Terms() {
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
        <Button variant="ghost" asChild className="mb-4 -ml-2 gap-2">
          <Link to="/auth"><ArrowLeft className="h-4 w-4" />Back</Link>
        </Button>
        <article className="rounded-3xl bg-card px-5 py-8 text-[15px] leading-relaxed sm:px-10 sm:py-12 [&_section]:max-w-[65ch] [&_h2]:text-[17px] [&_h2]:leading-6 [&_h2]:[font-stretch:108%]">
        <h1 className="font-wide text-[32px] leading-none sm:text-[40px] lg:text-[44px]">Terms of Service</h1>
        <p className="mt-2 mb-10 text-sm text-muted-foreground">Last updated: October 2026</p>

        <div className="space-y-8 text-muted-foreground">

          <section>
            <h2 className="text-xl font-semibold text-foreground mb-3">1. Acceptance</h2>
            <p>
              By accessing or using Shoplane ("the Service"), you agree to be bound by these Terms.
              If you are using the Service on behalf of an organisation, you represent that you have authority
              to bind that organisation to these Terms.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground mb-3">2. Description of service</h2>
            <p>
              Shoplane is a workshop management platform for garages, fabrication shops, marine and plant service
              companies and service fleets. It provides tools for managing projects, quotes, invoices, appointments,
              inventory, shipping and staff. If your workshop uses the AI assistant, its answers are generated
              automatically and may be wrong, so check anything important.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground mb-3">3. Account responsibilities</h2>
            <ul className="list-disc pl-6 space-y-2">
              <li>You are responsible for maintaining the confidentiality of your login credentials</li>
              <li>You must notify us immediately of any unauthorised access to your account</li>
              <li>You must not share your account with others or allow multiple concurrent sessions under one account</li>
              <li>Accounts are non-transferable</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground mb-3">4. Acceptable use</h2>
            <p className="mb-2">You agree not to:</p>
            <ul className="list-disc pl-6 space-y-2">
              <li>Use the Service for any unlawful purpose or in violation of any applicable laws</li>
              <li>Attempt to gain unauthorised access to any part of the Service or its infrastructure</li>
              <li>Upload malicious code, viruses, or any content intended to disrupt the Service</li>
              <li>Reverse engineer, decompile, or attempt to extract source code from the Service</li>
              <li>Resell or sublicense access to the Service without our written consent</li>
              <li>Use the Service to store or process sensitive personal data beyond the scope of normal workshop management (e.g. health records, payment card data)</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground mb-3">5. Data and privacy</h2>
            <p>
              Our collection and use of your data is governed by our{" "}
              <Link to="/privacy" className="underline text-foreground">Privacy Policy</Link>, which is
              incorporated into these Terms by reference. By using the Service, you consent to the
              data practices described in that policy.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground mb-3">6. Intellectual property</h2>
            <p>
              The Service and its original content, features, and functionality are owned by Blumint Digital Limited
              and are protected by copyright, trademark, and other intellectual property laws.
              You retain ownership of all data you input into the Service.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground mb-3">7. Limitation of liability</h2>
            <p>
              To the maximum extent permitted by applicable law, Blumint Digital Limited shall not be liable for
              any indirect, incidental, special, consequential, or punitive damages, including loss of
              profits, data, or business goodwill, arising from your use of or inability to use the Service.
              Our total liability to you shall not exceed the amounts paid by you (if any) in the 12 months
              preceding the claim.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground mb-3">8. Availability and changes</h2>
            <p>
              Our target is for the Service to be available 99.9% of the time each month, excluding notified
              planned maintenance and events outside our reasonable control. Your workshop's Customer Agreement
              sets out how availability is measured and the service credits that apply. We may improve or change
              parts of the Service over time, with reasonable notice of anything that materially affects you. We may
              update these Terms from time to time; continued use after changes take effect constitutes acceptance.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground mb-3">9. Termination</h2>
            <p>
              We may suspend or terminate your access to the Service immediately, without prior notice,
              if you violate these Terms. Upon termination, your right to use the Service ceases immediately.
              You may request export of your data within 30 days of termination.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground mb-3">10. Governing law</h2>
            <p>
              These Terms are governed by the laws of England and Wales. Any disputes shall be subject
              to the exclusive jurisdiction of the courts of England and Wales.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground mb-3">11. Contact</h2>
            <p>
              Blumint Digital Limited<br />
              Email: <a href="mailto:legal@blumintdigital.uk" className="underline text-foreground">legal@blumintdigital.uk</a>
            </p>
          </section>
        </div>
        </article>
      </div>
    </div>
  );
}
