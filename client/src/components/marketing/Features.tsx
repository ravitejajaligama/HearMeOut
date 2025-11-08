import { Card, CardContent } from "@/components/ui/card";
import { MessageSquare, Mic, HandMetal, Zap, Shield, Users } from "lucide-react";

const features = [
  {
    icon: HandMetal,
    title: "Sign Language Recognition",
    description: "Advanced AI converts sign language to text in real-time, making conversations natural and effortless.",
  },
  {
    icon: Mic,
    title: "Speech to Text",
    description: "Crystal-clear voice recognition that captures every word, even in noisy environments.",
  },
  {
    icon: MessageSquare,
    title: "Live Captions",
    description: "Automatic captions appear instantly during calls, ensuring nothing gets missed.",
  },
  {
    icon: Zap,
    title: "Lightning Fast",
    description: "Zero latency translation powered by cutting-edge AI, feels like natural conversation.",
  },
  {
    icon: Shield,
    title: "Privacy First",
    description: "End-to-end encryption keeps your conversations secure and private.",
  },
  {
    icon: Users,
    title: "Group Calls",
    description: "Connect with multiple people simultaneously with full accessibility features.",
  },
];

const Features = () => {
  return (
    <section className="py-24 bg-muted/30">
      <div className="container px-4 mx-auto">
        <div className="text-center max-w-3xl mx-auto mb-16 space-y-4">
          <h2 className="text-4xl lg:text-5xl font-bold">
            Powerful Features for
            <span className="bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent"> Everyone</span>
          </h2>
          <p className="text-xl text-muted-foreground">
            Technology that adapts to you, not the other way around
          </p>
        </div>
        
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
          {features.map((feature, index) => {
            const Icon = feature.icon;
            return (
              <Card 
                key={index}
                className="border-2 hover:border-primary/50 transition-all duration-300 hover:shadow-card-hover group"
              >
                <CardContent className="p-8 space-y-4">
                  <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-primary to-secondary flex items-center justify-center group-hover:scale-110 transition-transform duration-300">
                    <Icon className="w-7 h-7 text-primary-foreground" />
                  </div>
                  <h3 className="text-2xl font-semibold">{feature.title}</h3>
                  <p className="text-muted-foreground leading-relaxed">
                    {feature.description}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </section>
  );
};

export default Features;
