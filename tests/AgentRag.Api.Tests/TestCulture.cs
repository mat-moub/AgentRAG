using System.Globalization;
using System.Runtime.CompilerServices;

namespace AgentRag.Api.Tests;

internal static class TestCulture
{
    /// <summary>
    /// API messages follow the interface language, which defaults to the machine's outside a request. Tests that
    /// call a controller directly expect English whatever the language of the machine running them.
    /// </summary>
    [ModuleInitializer]
    internal static void UseEnglishInterface()
    {
        CultureInfo.DefaultThreadCurrentUICulture = new CultureInfo("en");
        CultureInfo.CurrentUICulture = new CultureInfo("en");
    }
}
