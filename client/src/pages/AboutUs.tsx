import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Heart } from "lucide-react";
import { useNavigate } from "react-router-dom";

const teamMembers = [
  {
    name: "Kowsalya Devi",
    contact: "9381521439",
  },
  {
    name: "Ajay",
    contact: "9866694235",
  },
  {
    name: "Ravi Teja",
    contact: "9440844888",
  },
  {
    name: "Charitha",
    contact: "9618410179",
  },
  {
    name: "Jagannadam",
    contact: "9701154873",
  },
  {
    name: "Sonika",
    contact: "9398886305",
  },
];

const AboutUs = () => {
  const navigate = useNavigate();

  return (
    <main className="min-h-screen bg-gradient-to-br from-background via-muted to-background">
      <div className="container px-4 py-12 mx-auto">
        <Button
          variant="ghost"
          className="mb-8"
          onClick={() => navigate("/")}
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back to Home
        </Button>

        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-16 space-y-4">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary/10 border border-primary/20 mb-4">
              <Heart className="w-4 h-4 text-primary" />
              <span className="text-sm font-medium text-primary">About Our Team</span>
            </div>
            <h1 className="text-5xl lg:text-6xl font-bold">
              <span className="bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent">
                Meet the Team
              </span>
            </h1>
            <p className="text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
              We are a passionate team of 6 developers and designers dedicated to breaking down communication barriers and making technology accessible for everyone.
            </p>
          </div>

          <div className="mb-16">
            <Card className="border-2 bg-gradient-to-br from-primary/5 to-secondary/5">
              <CardContent className="p-8">
                <h2 className="text-3xl font-bold mb-4 text-center">
                  Our Mission
                </h2>
                <p className="text-lg text-muted-foreground text-center leading-relaxed">
                  At HearMeOut, we believe that communication should have no limits. Our mission is to create innovative technology that empowers people with different abilities to connect, collaborate, and communicate seamlessly. We're committed to building a more inclusive digital world where everyone can participate fully.
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="mb-8">
            <h2 className="text-3xl font-bold mb-8 text-center">
              Our Team Members
            </h2>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {teamMembers.map((member, index) => (
                <Card
                  key={index}
                  className="border-2 hover:border-primary/50 transition-all duration-300 hover:shadow-card-hover group"
                >
                  <CardContent className="p-6 space-y-3 text-center">
                    <h3 className="text-xl font-semibold">{member.name}</h3>
                    <p className="text-sm text-muted-foreground">
                      Contact: {member.contact}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>

          <div className="mt-16 text-center">
            <Card className="border-2 bg-gradient-to-br from-primary/10 to-secondary/10">
              <CardContent className="p-8">
                <h2 className="text-2xl font-bold mb-4">
                  Want to Join Us?
                </h2>
                <p className="text-muted-foreground mb-6">
                  We're always looking for passionate individuals who share our vision of accessible technology.
                </p>
                <Button
                  size="lg"
                  className="shadow-lg hover:shadow-xl transition-all duration-300"
                  onClick={() => navigate("/signup")}
                >
                  Get Started
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </main>
  );
};

export default AboutUs;

