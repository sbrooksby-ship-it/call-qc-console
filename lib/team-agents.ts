type TeamAgent = {
  name: string;
  aliases?: string[];
  matchFirstName?: boolean;
};

export const TEAM_AGENTS: Record<string, TeamAgent[]> = {
  "Team Oswaldo": [
    { name: "RAUL CANALES GALLEGOS" },
    { name: "THELMA ALONDRA MONSIVAIS HERNANDEZ", aliases: ["Alondra", "Alondra Monsivais Hernandez"] },
    { name: "JULIUS CARINAN" },
    { name: "BERNADETTER TOROY", aliases: ["Bernadette Toroy", "Bernadette Arana"] },
    { name: "ADRIEL HEZRAÍ GÁMEZ GARCÍA", aliases: ["Adriel Gamez"] },
    { name: "MARIZ", matchFirstName: true },
    { name: "DANILYN", matchFirstName: true },
  ],
  "Team Jose": [
    { name: "DENIA NAOMI CAZARES SALAZAR", aliases: ["Denia Cazares"] },
    { name: "FELIX LOPEZ GARZA", aliases: ["Felix Garza"] },
    { name: "VIVIAN BANIQUED", aliases: ["Vivan"], matchFirstName: true },
    { name: "MIGUEL ANGEL RODRIGUEZ SALAZAR", aliases: ["Miguel R", "Miguel Rodriguez Salazar"] },
    { name: "NESTOR ALFREDO GOVEA GONZALEZ", aliases: ["Nestor Gonzalez"], matchFirstName: true },
    { name: "FRANCISCO MIGUEL BAUTISTA MADRIGAL", aliases: ["Francisco Bautista"] },
  ],
  "Team Evanson": [
    { name: "CARLOS FERNANDES" },
    { name: "TYRONE MEREJILDO" },
    { name: "ROSE FERDINAND" },
    { name: "KARL NIKKO DE LEON", aliases: ["Karl Leon"] },
    { name: "MICHAEL NKANTA" },
  ],
  "Team Tamara": [
    { name: "JESUS ABELANTONIO MARTINEZ GUZMAN", aliases: ["Jesus Guzman"] },
    { name: "PATRICK SAM-MBOMA" },
    { name: "ELAINE BAGANGAN", matchFirstName: true },
    { name: "IMELDA CARDONA CASILLAS" },
    { name: "MICHEL ALEJANDRO SANDOVAL OCHOA", aliases: ["Michel Sandoval", "Michel Sandobal"] },
  ],
};

function canonicalAgentName(name: string): string {
  return name.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\s+/g, " ").replace(/^franscisco\b/, "francisco");
}

export function matchesTeamAgent(agent: string, team: string): boolean {
  if (!Object.prototype.hasOwnProperty.call(TEAM_AGENTS, team)) return false;
  const members = TEAM_AGENTS[team];

  const agentTokens = canonicalAgentName(agent).split(" ");
  if (agentTokens.length === 1 && agentTokens[0] === "miguel") return false;
  return members.some(({ name, aliases = [], matchFirstName }) =>
    [name, ...aliases].some((candidate) => {
      const candidateTokens = canonicalAgentName(candidate).split(" ");
      return (matchFirstName && agentTokens[0] === candidateTokens[0])
        || (agentTokens.length <= candidateTokens.length
        && agentTokens.every((token, index) =>
          token.length > 0 && (token === candidateTokens[index]
            || (index > 0 && token.length === 1 && candidateTokens[index].startsWith(token)))));
    }));
}
