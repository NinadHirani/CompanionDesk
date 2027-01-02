package app.companiondesk.assistant;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CompanionNativePlugin.class);
        registerPlugin(PhoneAI.class);
        registerPlugin(PhoneControls.class);
        super.onCreate(savedInstanceState);
    }
}
