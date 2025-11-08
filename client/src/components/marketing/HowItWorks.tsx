import { Card, CardContent } from "@/components/ui/card";
import { ArrowRight } from "lucide-react";

const steps = [
  {
    number: "01",
    title: "Start Your Call",
    description: "Click to begin. No downloads, no sign-ups required. Just instant access.",
  },
  {
    number: "02",
    title: "Enable Features",
    description: "Turn on sign language recognition or speech-to-text with one tap.",
  },
  {
    number: "03",
    title: "Communicate Freely",
    description: "Talk, sign, or type - everything is translated in real-time for everyone.",
  },
];

const HowItWorks = () => {
  return (
    <section className="py-24">
      <div className="container px-4 mx-auto">
        <div className="text-center max-w-3xl mx-auto mb-16 space-y-4">
          <h2 className="text-4xl lg:text-5xl font-bold">
            Simple. Powerful.
            <span className="bg-gradient-to-r from-secondary to-accent bg-clip-text text-transparent"> Accessible.</span>
          </h2>
          <p className="text-xl text-muted-foreground">
            Get started in three easy steps
          </p>
        </div>

        <div className="grid lg:grid-cols-3 gap-8 max-w-6xl mx-auto">
          {steps.map((step, index) => (
            <div key={index} className="relative">
              <Card className="h-full border-2 hover:border-secondary/50 transition-all duration-300 hover:shadow-card group">
                <CardContent className="p-8 space-y-6">
                  <div className="text-6xl font-bold text-primary/10 group-hover:text-primary/20 transition-colors duration-300">
                    {step.number}
                  </div>
                  <h3 className="text-2xl font-semibold">{step.title}</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    {step.description}
                  </p>
                </CardContent>
              </Card>
              
              {index < steps.length - 1 && (
                <div className="hidden lg:block absolute top-1/2 -right-4 transform -translate-y-1/2 z-10">
                  <ArrowRight className="w-8 h-8 text-primary" />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default HowItWorks;
