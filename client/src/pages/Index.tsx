import Hero from "@/components/marketing/Hero";
import Features from "@/components/marketing/Features";

const Index = () => {
  return (
    <main className="min-h-screen">
      <Hero />
      <div id="features">
        <Features />
      </div>
    </main>
  );
};

export default Index;
