using System.Security.Cryptography;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;

/// <summary>
/// OAuth keys shared by the test hosts of a run. OpenIddict's ephemeral keys are new 4096-bit RSA keys for every host,
/// which took most of the time of the suite.
/// </summary>
internal static class TestSigningKeys
{
    private static readonly RsaSecurityKey Encryption = new(RSA.Create(2048));
    private static readonly RsaSecurityKey Signing = new(RSA.Create(2048));

    public static void AddTestKeys(this OpenIddictServerBuilder server) => server.AddEncryptionKey(Encryption).AddSigningKey(Signing);
}
